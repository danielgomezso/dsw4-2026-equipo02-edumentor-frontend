import { afterNextRender, Directive, ElementRef, Component, Input, inject } from '@angular/core';
import { HubPage } from './page';
import { I18nService } from '../../i18n/i18n.service';
@Directive({ selector: '[hubOverlay]' })
class OverlayDirective {
  private readonly element = inject(ElementRef<HTMLElement>).nativeElement;
  constructor() {
    afterNextRender(() => {
      if (this.element instanceof HTMLDialogElement) this.element.showModal();
      else this.element.showPopover?.();
    });
  }
}

@Component({ imports: [OverlayDirective], selector: 'hub-feedback', template: `
  @if (page.loading()) { <p class="hub-loading" role="status">{{ i18n.t('loading') }}</p> }
  @if (page.failure()) { <p #notice hubOverlay popover="manual" class="hub-notice error" role="alert" (animationend)="notice.hidePopover()">{{ page.api.error(page.failure()) }}</p> }
  @for (notice of page.success(); track notice) { <p class="hub-notice saved" (animationend)="page.success.set([])" role="status">{{ i18n.t('saved') }}</p> }
  @if (page.confirmation(); as prompt) {
    <dialog hubOverlay class="hub-modal hub-confirm" aria-labelledby="confirm-title" (cancel)="page.answer(false)">
      <h2 id="confirm-title">{{ prompt.message }}</h2>
      <div class="hub-actions">
        <button type="button" autofocus class="hub-secondary" (click)="page.answer(false)">{{ i18n.t('back') }}</button>
        <button type="button" class="hub-button" (click)="page.answer(true)">{{ i18n.t('confirm') }}</button>
      </div>
    </dialog>
  }
` })
export class FeedbackComponent { @Input({ required: true }) page!: HubPage; readonly i18n = inject(I18nService); }
