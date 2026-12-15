package au.gov.ga.egis.erml.wps;

import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import javax.sql.DataSource;

/**
 * Mineral occurrences, their er:child links and their dated commodity estimates, read once from the
 * harvest database (PostgreSQL schema {@code erml}, or a GeoPackage) and kept until it is reloaded. The same values the ERML 3.0 features carry: an estimate
 * is er:OreMeasureObservation, a measure its er:Resource / er:Reserve, a point one er:CommodityMeasure.
 */
final class EstimateStore {

    /** An occurrence, keyed (like the web client) by its published identifier. */
    record Occurrence(String identifier, String name, String parentHref, List<String> children) {}

    /** Quantity as published: value and unit code (either may be null). */
    record Qty(Double value, String uom) {
        boolean finite() {
            return value != null && Double.isFinite(value);
        }
    }

    /** One commodity in one measure of one dated estimate. */
    record Point(String occurrenceId, String kind, String category, String method, String commodity,
                 String date, long time, Qty amount, Qty grade, Qty ore) {}

    final Map<String, Occurrence> occurrences;
    /** estimate points by occurrence identifier */
    final Map<String, List<Point>> points;

    private EstimateStore(Map<String, Occurrence> occurrences, Map<String, List<Point>> points) {
        this.occurrences = occurrences;
        this.points = points;
    }

    private static EstimateStore cached;
    private static String cachedKey;

    /**
     * The store for a database, reloaded when it is harvested or loaded again.
     *
     * @param source connections of the erl:ErmlLite store
     * @param schema schema of the ERML tables (e.g. "erml"), or null for a GeoPackage
     * @param storeKey identifies the store (its catalog id)
     */
    static synchronized EstimateStore forDatabase(DataSource source, String schema, String storeKey) throws SQLException {
        String prefix = schema == null ? "" : '"' + schema.replace("\"", "\"\"") + "\".";
        try (Connection db = source.getConnection(); Statement st = db.createStatement()) {
            String key = storeKey + '|' + version(st, schema, prefix);
            if (!key.equals(cachedKey)) {
                cached = load(st, prefix);
                cachedKey = key;
            }
            return cached;
        }
    }

    /** Changes with every harvest (harvested_at) and, in Postgres, every load (the schema is recreated). */
    private static String version(Statement st, String schema, String prefix) throws SQLException {
        StringBuilder v = new StringBuilder();
        try (ResultSet rs = st.executeQuery("SELECT value FROM " + prefix + "harvest_metadata WHERE key = 'harvested_at'")) {
            if (rs.next()) v.append(rs.getString(1));
        }
        if (schema != null) {
            try (ResultSet rs = st.executeQuery("SELECT oid FROM pg_namespace WHERE nspname = '"
                    + schema.replace("'", "''") + "'")) {
                if (rs.next()) v.append('|').append(rs.getLong(1));
            }
        }
        return v.toString();
    }

    private static EstimateStore load(Statement st, String prefix) throws SQLException {
        {
            Map<String, String> identifierById = new HashMap<>();
            Map<String, Occurrence> occurrences = new HashMap<>();
            try (ResultSet rs = st.executeQuery("SELECT id, identifier, name, parent_href FROM " + prefix + "mineral_occurrence")) {
                while (rs.next()) {
                    String identifier = rs.getString(2);
                    identifierById.put(rs.getString(1), identifier);
                    occurrences.put(identifier, new Occurrence(identifier, rs.getString(3), rs.getString(4), new ArrayList<>()));
                }
            }
            try (ResultSet rs = st.executeQuery("SELECT parent_id, child_identifier FROM " + prefix + "mo_child")) {
                while (rs.next()) {
                    Occurrence parent = occurrences.get(identifierById.get(rs.getString(1)));
                    if (parent != null && rs.getString(2) != null) parent.children().add(rs.getString(2));
                }
            }
            Map<String, List<Point>> points = new HashMap<>();
            String sql = """
                SELECT o.mineral_occurrence_id, o.observation_date,
                       COALESCE(o.classification_method_label, o.classification_method_uri, 'Unspecified method'),
                       m.measure_type, m.category_label, m.category_uri, m.ore_value, m.ore_uom,
                       COALESCE(c.commodity_label, c.commodity_uri, '#' || cm.commodity_id),
                       cm.grade_value, cm.grade_uom, cm.commodity_amount_value, cm.commodity_amount_uom
                FROM {p}ore_measure_observation o
                JOIN {p}ore_measure m ON m.observation_id = o.id
                JOIN {p}commodity_measure cm ON cm.ore_measure_id = m.id
                LEFT JOIN {p}commodity c ON c.id = cm.commodity_id
                """.replace("{p}", prefix);
            try (ResultSet rs = st.executeQuery(sql)) {
                while (rs.next()) {
                    String occurrenceId = identifierById.get(rs.getString(1));
                    String date = rs.getString(2);
                    Long time = parseTime(date);
                    if (occurrenceId == null || time == null) continue;
                    String kind = rs.getString(4);
                    String category = rs.getString(5) != null ? rs.getString(5)
                            : rs.getString(6) != null ? lastSegment(rs.getString(6)) : kind;
                    Point p = new Point(occurrenceId, kind, category, rs.getString(3), rs.getString(9), date, time,
                            qty(rs, 12, 13), qty(rs, 10, 11), qty(rs, 7, 8));
                    points.computeIfAbsent(occurrenceId, k -> new ArrayList<>()).add(p);
                }
            }
            return new EstimateStore(occurrences, points);
        }
    }

    private static Qty qty(ResultSet rs, int valueColumn, int uomColumn) throws SQLException {
        double value = rs.getDouble(valueColumn);
        Double boxed = rs.wasNull() ? null : value;
        String uom = rs.getString(uomColumn);
        return boxed == null && uom == null ? null : new Qty(boxed, uom);
    }

    private static String lastSegment(String uri) {
        String[] parts = uri.split("/");
        for (int i = parts.length - 1; i >= 0; i--) if (!parts[i].isEmpty()) return parts[i];
        return uri;
    }

    /** Epoch milliseconds (UTC) of an xsd date / dateTime, as the browser's Date.parse reads them. */
    static Long parseTime(String date) {
        if (date == null || date.isBlank()) return null;
        String d = date.trim();
        try {
            if (d.length() == 4) d += "-01-01";
            else if (d.length() == 7) d += "-01";
            if (d.length() == 10) return LocalDate.parse(d).atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli();
            return OffsetDateTime.parse(d).toInstant().toEpochMilli();
        } catch (DateTimeParseException e) {
            return null;
        }
    }
}
