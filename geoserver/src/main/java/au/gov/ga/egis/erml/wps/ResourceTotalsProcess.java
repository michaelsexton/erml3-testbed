package au.gov.ga.egis.erml.wps;

import java.io.IOException;
import java.io.Serializable;
import java.sql.SQLException;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.Deque;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;

import org.geoserver.catalog.Catalog;
import org.geoserver.catalog.DataStoreInfo;
import org.geoserver.catalog.FeatureTypeInfo;
import org.geoserver.wps.process.RawData;
import org.geoserver.wps.process.StringRawData;
import org.geotools.api.data.FeatureSource;
import org.geotools.api.data.Query;
import org.geotools.api.feature.Feature;
import org.geotools.api.feature.Property;
import org.geotools.api.filter.Filter;
import org.geotools.feature.FeatureIterator;
import org.geotools.filter.text.cql2.CQLException;
import org.geotools.filter.text.ecql.ECQL;
import org.geotools.jdbc.JDBCDataStore;
import org.geotools.process.ProcessException;
import org.geotools.process.factory.DescribeParameter;
import org.geotools.process.factory.DescribeProcess;
import org.geotools.process.factory.DescribeResult;

import au.gov.ga.egis.erml.wps.EstimateStore.Occurrence;
import au.gov.ga.egis.erml.wps.EstimateStore.Point;
import au.gov.ga.egis.erml.wps.EstimateStore.Qty;

/**
 * Yearly resource / reserve totals for one commodity over the mineral occurrences selected by an ECQL
 * filter on erl:MineralOccurrenceView and all their descendants (er:child). The rules are those of the
 * web client's per-occurrence "Analyse Resources" totals:
 * <ul>
 *   <li>contained amount is ore × grade where an estimate gives those but no amount;</li>
 *   <li>an occurrence's own estimates are ignored when a descendant reports, to avoid double counting;</li>
 *   <li>each zone contributes the last estimate of each kind it reported in a year, whatever the
 *       classification code (JORC, NI 43-101, SAMREC, ...);</li>
 *   <li>zones are grouped by their parent (normally the deposit); a group's report for a year replaces its
 *       previous one, and carries forward in years the group does not report;</li>
 *   <li>series are per kind (categories combined) or kind + category; classification codes are summed.</li>
 * </ul>
 * Amounts and ore are returned in tonnes, with the parts that make up the ore-weighted grade.
 */
@DescribeProcess(title = "Resource totals by year",
        description = "Sums mineral resource and ore reserve estimates for one commodity, year by year, over the "
                + "mineral occurrences matching an ECQL filter on erl:MineralOccurrenceView and their descendants. "
                + "Returns JSON.")
public class ResourceTotalsProcess implements ErmlProcess {

    static final String VIEW_WORKSPACE = "erl";
    static final String VIEW_NAME = "MineralOccurrenceView";
    /** PostgreSQL schema of the ERML tables (tools/pg_load.py --schema) */
    static final String ERML_SCHEMA = "erml";

    /** Mass units in tonnes (as the web client). */
    static final Map<String, Double> TONNES = Map.of("t", 1d, "kt", 1e3, "Mt", 1e6, "kg", 1e-3, "g", 1e-6,
            "oz", 31.1034768e-6, "koz", 31.1034768e-3, "Moz", 31.1034768);
    /** Grade units as a mass fraction. */
    static final Map<String, Double> FRACTION = Map.of("%", 1e-2, "kg/t", 1e-3, "g/t", 1e-6, "ppm", 1e-6, "ppb", 1e-9);
    static final Map<String, String> KIND_TOTALS = Map.of("Resource", "Total mineral resource",
            "Reserve", "Total ore reserve", "Endowment", "Total endowment");

    private final Catalog catalog;

    public ResourceTotalsProcess(Catalog catalog) {
        this.catalog = catalog;
    }

    @DescribeResult(name = "result", description = "Yearly totals (JSON)", type = RawData.class,
            meta = {"mimeTypes=application/json"})
    public RawData execute(
            @DescribeParameter(name = "filter", min = 0,
                    description = "ECQL on erl:MineralOccurrenceView selecting the occurrences to total; "
                            + "their descendants are included. Default: all.") String filter,
            @DescribeParameter(name = "commodity", min = 0,
                    description = "Commodity label, e.g. gold. Default: the commodity most occurrences report.")
            String commodity,
            @DescribeParameter(name = "combine", min = 0,
                    description = "Combine resource / reserve categories into one total per kind (default true)")
            Boolean combine,
            @DescribeParameter(name = "maxParts", min = 0,
                    description = "Largest contributions listed per yearly total (default 12)") Integer maxParts)
            throws IOException {
        FeatureTypeInfo view = catalog.getFeatureTypeByName(VIEW_WORKSPACE, VIEW_NAME);
        if (view == null) throw new ProcessException("Layer " + VIEW_WORKSPACE + ":" + VIEW_NAME + " is not published");
        EstimateStore store;
        try {
            store = estimates(view);
        } catch (SQLException e) {
            throw new ProcessException("Cannot read the estimates: " + e.getMessage(), e);
        }
        List<String> roots = selectRoots(view, filter);
        return new StringRawData(new Totals(store, roots, commodity, combine == null || combine,
                maxParts == null ? 12 : Math.max(0, maxParts)).toJson(), "application/json");
    }

    /**
     * The estimates, read through the connections of the store behind erl:MineralOccurrenceView: in
     * PostgreSQL from the ERML schema ({@value #ERML_SCHEMA}, or the erml.schema system property), in a
     * GeoPackage from its own tables.
     */
    private EstimateStore estimates(FeatureTypeInfo view) throws IOException, SQLException {
        DataStoreInfo info = (DataStoreInfo) view.getStore();
        Object store = info.getDataStore(null);
        // the catalog may hand out a wrapper (security, retyping) around the JDBC store
        while (!(store instanceof JDBCDataStore) && store instanceof org.geotools.api.data.DataStore ds
                && unwrap(ds) != null) {
            store = unwrap(ds);
        }
        if (!(store instanceof JDBCDataStore jdbc)) {
            throw new ProcessException("The store of " + VIEW_NAME + " is not a database (PostGIS or GeoPackage): "
                    + (store == null ? null : store.getClass().getName()));
        }
        Serializable dbtype = info.getConnectionParameters().get("dbtype");
        String schema = "geopkg".equals(dbtype == null ? null : dbtype.toString()) ? null
                : System.getProperty("erml.schema", ERML_SCHEMA);
        return EstimateStore.forDatabase(jdbc.getDataSource(), schema, info.getId());
    }

    /** The store a decorating store wraps, or null. */
    private static Object unwrap(org.geotools.api.data.DataStore store) {
        if (store instanceof org.geotools.data.store.DecoratingDataStore d) return d.unwrap(JDBCDataStore.class);
        try {
            java.lang.reflect.Method m = store.getClass().getMethod("unwrap", Class.class);
            Object inner = m.invoke(store, JDBCDataStore.class);
            return inner == store ? null : inner;
        } catch (ReflectiveOperationException | RuntimeException e) {
            return null;
        }
    }

    /** ERML 3.0 identifiers (specification_uri) of the view records matching the filter. */
    private static List<String> selectRoots(FeatureTypeInfo view, String cql) throws IOException {
        Filter filter;
        try {
            filter = cql == null || cql.isBlank() ? Filter.INCLUDE : ECQL.toFilter(cql);
        } catch (CQLException e) {
            throw new ProcessException("Invalid filter: " + e.getMessage(), e);
        }
        Query query = new Query();
        query.setFilter(filter);
        query.setPropertyNames("specification_uri");
        FeatureSource<?, ?> source = view.getFeatureSource(null, null);
        List<String> roots = new ArrayList<>();
        FeatureIterator<?> it = source.getFeatures(query).features();
        try {
            while (it.hasNext()) {
                Property p = ((Feature) it.next()).getProperty("specification_uri");
                if (p != null && p.getValue() != null) roots.add(p.getValue().toString());
            }
        } finally {
            it.close();
        }
        return roots;
    }

    static Double inTonnes(Qty q) {
        Double factor = q == null ? null : TONNES.get(q.uom());
        return factor != null && q.finite() ? q.value() * factor : null;
    }

    static int yearOf(long time) {
        return Instant.ofEpochMilli(time).atZone(ZoneOffset.UTC).getYear();
    }

    /** One estimate point with its tonnages. */
    record Row(Point p, Double amountT, Double oreT, boolean derived) {}

    /** The computation for one request. */
    static final class Totals {
        private final EstimateStore store;
        private final boolean combine;
        private final int maxParts;
        private final int rootCount;
        private final Set<String> occurrenceIds = new LinkedHashSet<>();
        private final Map<String, Set<String>> commodities = new TreeMap<>();
        private final String commodity;
        private final List<Row> rows = new ArrayList<>();

        Totals(EstimateStore store, List<String> roots, String requested, boolean combine, int maxParts) {
            this.store = store;
            this.combine = combine;
            this.maxParts = maxParts;
            this.rootCount = new HashSet<>(roots).size();
            // the selected occurrences and all their descendants
            Deque<String> queue = new ArrayDeque<>(roots);
            while (!queue.isEmpty()) {
                String id = queue.pop();
                if (!occurrenceIds.add(id)) continue;
                Occurrence o = store.occurrences.get(id);
                if (o != null) queue.addAll(o.children());
            }
            for (String id : occurrenceIds) {
                for (Point p : store.points.getOrDefault(id, List.of())) {
                    if (finite(p.amount()) || finite(p.grade()) || finite(p.ore())) {
                        commodities.computeIfAbsent(p.commodity(), k -> new HashSet<>()).add(id);
                    }
                }
            }
            this.commodity = requested != null && commodities.containsKey(requested) ? requested
                    : commodities.entrySet().stream()
                            .max(Comparator.<Map.Entry<String, Set<String>>>comparingInt(e -> e.getValue().size())
                                    .thenComparing(Map.Entry::getKey, Comparator.reverseOrder()))
                            .map(Map.Entry::getKey).orElse(null);
            for (String id : occurrenceIds) {
                for (Point p : store.points.getOrDefault(id, List.of())) {
                    if (!p.commodity().equals(commodity)) continue;
                    Double amountT = inTonnes(p.amount());
                    boolean derived = false;
                    if (!finite(p.amount())) {
                        Double oreT = inTonnes(p.ore());
                        Double fraction = p.grade() == null ? null : FRACTION.get(p.grade().uom());
                        if (oreT != null && fraction != null && p.grade().finite()) {
                            amountT = oreT * p.grade().value() * fraction;
                            derived = true;
                        }
                    }
                    rows.add(new Row(p, amountT, inTonnes(p.ore()), derived));
                }
            }
        }

        private static boolean finite(Qty q) {
            return q != null && q.finite();
        }

        private String parentOf(String id) {
            Occurrence o = store.occurrences.get(id);
            return o == null ? null : o.parentHref();
        }

        private String nameOf(String id) {
            Occurrence o = store.occurrences.get(id);
            return o == null ? null : o.name();
        }

        String toJson() {
            List<Row> usable = rows.stream().filter(r -> r.amountT() != null || r.oreT() != null).toList();

            // occurrences with a reporting descendant
            Set<String> covered = new HashSet<>();
            for (String id : usable.stream().map(r -> r.p().occurrenceId()).collect(java.util.stream.Collectors.toSet())) {
                Set<String> visited = new HashSet<>();
                for (String parent = occurrenceIds.contains(id) ? parentOf(id) : null;
                     parent != null && visited.add(parent);
                     parent = occurrenceIds.contains(parent) ? parentOf(parent) : null) {
                    covered.add(parent);
                }
            }
            List<Row> leaf = usable.stream().filter(r -> !covered.contains(r.p().occurrenceId())).toList();

            Map<String, Long> latestInYear = new HashMap<>();
            for (Row r : leaf) {
                latestInYear.merge(r.p().occurrenceId() + '|' + r.p().kind() + '|' + yearOf(r.p().time()),
                        r.p().time(), Math::max);
            }
            Map<String, TreeMap<Integer, List<Row>>> reports = new LinkedHashMap<>();
            for (Row r : leaf) {
                int year = yearOf(r.p().time());
                if (latestInYear.get(r.p().occurrenceId() + '|' + r.p().kind() + '|' + year) != r.p().time()) continue;
                String parent = parentOf(r.p().occurrenceId());
                String group = parent != null ? parent : r.p().occurrenceId();
                reports.computeIfAbsent(group, k -> new TreeMap<>()).computeIfAbsent(year, k -> new ArrayList<>()).add(r);
            }

            Set<Integer> years = new TreeSet<>();
            leaf.forEach(r -> years.add(yearOf(r.p().time())));
            List<Total> totals = new ArrayList<>();
            for (int year : years) {
                List<Part> current = new ArrayList<>();
                long time = Long.MIN_VALUE;
                for (Map.Entry<String, TreeMap<Integer, List<Row>>> group : reports.entrySet()) {
                    Map.Entry<Integer, List<Row>> latest = group.getValue().floorEntry(year);
                    if (latest == null) continue;
                    for (Row r : latest.getValue()) current.add(new Part(r, group.getKey()));
                    if (latest.getKey() == year) {
                        for (Row r : latest.getValue()) time = Math.max(time, r.p().time());
                    }
                }
                Map<String, Total> bySeries = new LinkedHashMap<>();
                for (Part part : current) {
                    Point p = part.row().p();
                    String series = combine ? p.kind() : p.kind() + '\u001f' + p.category();
                    long t = time;
                    bySeries.computeIfAbsent(series, k -> new Total(year, t, k, p)).parts.add(part);
                }
                totals.addAll(bySeries.values());
            }
            totals.sort(Comparator.comparingLong((Total t) -> -t.time).thenComparing(Total::label));

            Json json = new Json();
            json.open('{');
            json.key("selected").value(rootCount);
            json.key("occurrences").value(occurrenceIds.size());
            json.key("reporting").value(leaf.stream().map(r -> r.p().occurrenceId()).distinct().count());
            json.key("commodity").value(commodity);
            json.key("combine").value(combine);
            json.key("commodities").open('[');
            commodities.forEach((label, ids) -> {
                json.open('{').key("label").value(label).key("occurrences").value(ids.size()).close('}');
            });
            json.close(']');
            json.key("units").open('{');
            json.key("amount").units(rows.stream().filter(r -> !r.derived() && finite(r.p().amount())).map(r -> r.p().amount().uom()).toList(),
                    rows.stream().anyMatch(Row::derived) ? "t" : null);
            json.key("ore").units(rows.stream().filter(r -> finite(r.p().ore())).map(r -> r.p().ore().uom()).toList(), null);
            json.key("grade").units(rows.stream().filter(r -> finite(r.p().grade())).map(r -> r.p().grade().uom()).toList(), null);
            json.close('}');
            json.key("totals").open('[');
            for (Total t : totals) t.write(json, maxParts);
            json.close(']');
            json.close('}');
            return json.toString();
        }

        /** One zone's estimate in a yearly total; group is the occurrence it is grouped under. */
        record Part(Row row, String group) {}

        final class Total {
            final int year;
            final long time;
            final String series;
            final String kind, category;
            final List<Part> parts = new ArrayList<>();

            Total(int year, long time, String series, Point p) {
                this.year = year;
                this.time = time;
                this.series = series;
                this.kind = p.kind();
                this.category = p.category();
            }

            String label() {
                return combine ? KIND_TOTALS.getOrDefault(kind, "Total " + kind) : category;
            }

            void write(Json json, int maxParts) {
                double amount = 0, ore = 0, gradeAmount = 0, gradeOre = 0;
                int nAmount = 0, nOre = 0, nGrade = 0, nDerived = 0, nCarried = 0;
                for (Part part : parts) {
                    Row r = part.row();
                    if (r.amountT() != null) { amount += r.amountT(); nAmount++; }
                    if (r.oreT() != null) { ore += r.oreT(); nOre++; }
                    if (r.amountT() != null && r.oreT() != null && r.oreT() != 0) {
                        gradeAmount += r.amountT();
                        gradeOre += r.oreT();
                        nGrade++;
                    }
                    if (r.derived()) nDerived++;
                    if (yearOf(r.p().time()) != year) nCarried++;
                }
                json.open('{');
                json.key("year").value(year);
                json.key("time").value(time);
                json.key("date").value(Instant.ofEpochMilli(time).toString().substring(0, 10));
                json.key("series").value(series);
                json.key("label").value(label());
                json.key("kind").value(kind);
                // classification codes summed into this total, most parts first
                Map<String, Long> methods = new TreeMap<>();
                parts.forEach(part -> methods.merge(part.row().p().method(), 1L, Long::sum));
                json.key("methods").open('[');
                methods.entrySet().stream()
                        .sorted(Map.Entry.<String, Long>comparingByValue().reversed())
                        .forEach(e -> json.open('{').key("label").value(e.getKey()).key("parts").value(e.getValue()).close('}'));
                json.close(']');
                if (!combine) json.key("category").value(category);
                json.key("parts").value(parts.size());
                json.key("amount").open('{').key("tonnes").value(nAmount > 0 ? amount : null).key("parts").value(nAmount).close('}');
                json.key("ore").open('{').key("tonnes").value(nOre > 0 ? ore : null).key("parts").value(nOre).close('}');
                json.key("grade").open('{').key("amountTonnes").value(nGrade > 0 ? gradeAmount : null)
                        .key("oreTonnes").value(nGrade > 0 ? gradeOre : null).key("parts").value(nGrade).close('}');
                json.key("derived").value(nDerived);
                json.key("carried").value(nCarried);
                json.key("largest").open('[');
                parts.stream()
                        .sorted(Comparator.comparing((Part p) -> p.row().amountT(), Comparator.nullsLast(Comparator.reverseOrder()))
                                .thenComparing(p -> p.row().oreT(), Comparator.nullsLast(Comparator.reverseOrder())))
                        .limit(maxParts)
                        .forEach(part -> {
                            Row r = part.row();
                            json.open('{');
                            json.key("occurrence").value(nameOf(r.p().occurrenceId()));
                            json.key("identifier").value(r.p().occurrenceId());
                            String groupName = part.group().equals(r.p().occurrenceId()) ? null : nameOf(part.group());
                            if (groupName != null) json.key("group").value(groupName);
                            json.key("category").value(r.p().category());
                            json.key("method").value(r.p().method());
                            json.key("date").value(r.p().date());
                            json.key("amountTonnes").value(r.amountT());
                            json.key("oreTonnes").value(r.oreT());
                            json.key("derived").value(r.derived());
                            json.close('}');
                        });
                json.close(']');
                json.close('}');
            }
        }
    }

    /** Minimal JSON writer (no dependency beyond the JDK). */
    static final class Json {
        private final StringBuilder out = new StringBuilder();
        private boolean needComma;

        Json open(char c) {
            comma();
            out.append(c);
            needComma = false;
            return this;
        }

        Json close(char c) {
            out.append(c);
            needComma = true;
            return this;
        }

        Json key(String k) {
            comma();
            string(k);
            out.append(':');
            needComma = false;
            return this;
        }

        Json value(Object v) {
            comma();
            if (v == null) out.append("null");
            else if (v instanceof Boolean || v instanceof Integer || v instanceof Long) out.append(v);
            else if (v instanceof Double d) out.append(Double.isFinite(d) ? d.toString() : "null");
            else string(v.toString());
            needComma = true;
            return this;
        }

        /** Units by how often they are reported, most frequent first; `fallback` when none are. */
        Json units(List<String> reported, String fallback) {
            Map<String, Integer> counts = new HashMap<>();
            for (String u : reported) counts.merge(u == null ? "" : u, 1, Integer::sum);
            List<String> units = counts.entrySet().stream()
                    .sorted(Map.Entry.<String, Integer>comparingByValue().reversed().thenComparing(Map.Entry.comparingByKey()))
                    .map(Map.Entry::getKey).toList();
            if (units.isEmpty() && fallback != null) units = List.of(fallback);
            open('[');
            units.forEach(this::value);
            return close(']');
        }

        private void comma() {
            if (needComma) out.append(',');
        }

        private void string(String s) {
            out.append('"');
            for (int i = 0; i < s.length(); i++) {
                char c = s.charAt(i);
                switch (c) {
                    case '"' -> out.append("\\\"");
                    case '\\' -> out.append("\\\\");
                    case '\n' -> out.append("\\n");
                    case '\r' -> out.append("\\r");
                    case '\t' -> out.append("\\t");
                    default -> {
                        if (c < 0x20) out.append(String.format("\\u%04x", (int) c));
                        else out.append(c);
                    }
                }
            }
            out.append('"');
        }

        @Override
        public String toString() {
            return out.toString();
        }
    }
}
