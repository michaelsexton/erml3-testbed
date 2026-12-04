import { Component, inject, signal } from '@angular/core';

import { AboutPanel } from './about-panel';
import { DataService } from './data.service';
import { ExplorePanel } from './explore-panel';
import { InfoPanel } from './info-panel';
import { MapView } from './map-view';
import { ModelPanel } from './model-panel';
import { ResourceAnalysis } from './resource-analysis';
import { SearchPanel } from './search-panel';
import { StateService } from './state.service';
import { TimeChart } from './time-chart';
import { VocabPanel } from './vocab-panel';

@Component({
  selector: 'app-root',
  imports: [MapView, ExplorePanel, ModelPanel, VocabPanel, AboutPanel, SearchPanel, InfoPanel, TimeChart, ResourceAnalysis],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {
  protected readonly state = inject(StateService);
  protected readonly data = inject(DataService);
  protected readonly notice = signal(true);
  protected readonly menu = [
    { key: 'explore', title: 'Explore' },
    { key: 'model', title: 'ERML model' },
    { key: 'vocab', title: 'Vocabularies' },
    { key: 'about', title: 'About' },
  ] as const;
}
