import { Component, ElementRef, OnDestroy, effect, input, viewChild } from '@angular/core';
import {
  ArcElement, BarController, BarElement, CategoryScale, Chart, ChartConfiguration, DoughnutController, Filler, Legend,
  LineController, LineElement, LinearScale, PointElement, Tooltip,
} from 'chart.js';

Chart.register(ArcElement, BarController, BarElement, CategoryScale, DoughnutController, Filler, Legend, LineController, LineElement, LinearScale, PointElement, Tooltip);
Chart.defaults.font.family = 'Inter, system-ui, sans-serif';
Chart.defaults.font.size = 11;
Chart.defaults.color = '#66798a';

/** Gráfico Chart.js que recria/atualiza sozinho quando a configuração muda. */
@Component({
  selector: 'cs-chart',
  template: `<div class="chart-box" [style.height.px]="altura()"><canvas #c role="img" [attr.aria-label]="rotulo()"></canvas></div>`,
  styles: [':host{display:block}.chart-box{position:relative;width:100%}'],
})
export class ChartCmp implements OnDestroy {
  readonly config = input.required<ChartConfiguration>();
  readonly altura = input(260);
  readonly rotulo = input('Gráfico');
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('c');
  private chart?: Chart;

  constructor() {
    effect(() => {
      const cfg = this.config();
      this.chart?.destroy();
      this.chart = new Chart(this.canvas().nativeElement, { ...cfg, options: { responsive: true, maintainAspectRatio: false, ...cfg.options } });
    });
  }

  ngOnDestroy(): void { this.chart?.destroy(); }
}
