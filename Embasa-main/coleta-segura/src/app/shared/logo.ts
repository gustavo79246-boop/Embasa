import { Component, input } from '@angular/core';

/**
 * Marca original do ColetaSegura: gota d'água (saneamento) com uma confirmação dentro (identidade
 * verificada), nos tons de azul e verde-água já usados no app. Não reproduz a marca oficial da Embasa.
 */
@Component({
  selector: 'cs-logo',
  template: `
    <svg [attr.width]="size()" [attr.height]="size()" viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="ColetaSegura">
      <defs>
        <linearGradient id="csLogoGrad" x1="6" y1="4" x2="42" y2="44" gradientUnits="userSpaceOnUse">
          <stop offset="0" stop-color="#0a6cb8" />
          <stop offset="1" stop-color="#13a0a0" />
        </linearGradient>
      </defs>
      <path d="M24 3C24 3 9 21 9 30C9 38.2 15.8 44.5 24 44.5C32.2 44.5 39 38.2 39 30C39 21 24 3 24 3Z" fill="url(#csLogoGrad)" />
      <path d="M16.5 29.5L21.3 34.3L32 22" stroke="white" stroke-width="3.3" stroke-linecap="round" stroke-linejoin="round" fill="none" />
    </svg>
  `,
})
export class Logo {
  readonly size = input(28);
}
