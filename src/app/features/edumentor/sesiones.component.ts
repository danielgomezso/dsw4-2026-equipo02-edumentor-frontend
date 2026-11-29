import { Component, DestroyRef, ElementRef, OnInit, ViewChild, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { catchError, forkJoin, of, startWith, switchMap } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HubPage, integer, notBlank } from '../../shared/hub/page';
import { FieldComponent } from '../../shared/hub/field.component';
import { FeedbackComponent } from '../../shared/hub/feedback.component';
import { Disponibilidad, Estado, Materia, Sesion, Tutor } from './models';
@Component({
  selector: 'app-sesiones',
  imports: [RouterLink, ReactiveFormsModule, FieldComponent, FeedbackComponent],
  templateUrl: './sesiones.component.html',
})
export class SesionesComponent extends HubPage implements OnInit {
  @ViewChild('bookingDialog') private bookingDialog?: ElementRef<HTMLDialogElement>;
  @ViewChild('finishDialog') private finishDialog?: ElementRef<HTMLDialogElement>;
  private readonly fb = inject(FormBuilder).nonNullable;
  private readonly route = inject(ActivatedRoute);
  private readonly scheduleDestroy = inject(DestroyRef);
  readonly tutorSchedule = signal<Disponibilidad[]>([]);
  readonly scheduleLoading = signal(false);
  readonly scheduleError = signal('');
  readonly items = signal<Sesion[]>([]);
  readonly tutors = signal<Tutor[]>([]);
  readonly subjects = signal<Materia[]>([]);
  readonly status = signal('');
  readonly invalidDate = signal(false);
  readonly finishing = signal<Sesion | null>(null);
  readonly finishForm = this.fb.group({
    resumen: ['', [Validators.required, notBlank, Validators.maxLength(2000)]],
  });
  readonly states: Estado[] = [
    'REQUESTED',
    'CONFIRMED',
    'REJECTED',
    'CANCELLED',
    'IN_SESSION',
    'COMPLETED',
    'REVIEWED',
  ];
  readonly filtered = computed(() =>
    this.items()
      .filter((s) => !this.status() || s.estado === this.status())
      .sort((a, b) => Date.parse(b.fechaHora) - Date.parse(a.fechaHora)),
  );
  readonly form = this.fb.group({
    tutorId: [
      Number(this.route.snapshot.queryParamMap.get('tutorId')) || 0,
      [Validators.required, Validators.min(1)],
    ],
    materiaId: [0, [Validators.required, Validators.min(1)]],
    fechaHora: ['', Validators.required],
    duracionMinutos: [60, [Validators.required, Validators.min(15), Validators.max(240), integer]],
    modalidad: this.fb.control<'VIRTUAL' | 'PRESENCIAL'>('VIRTUAL', Validators.required),
    resumen: ['', Validators.maxLength(2000)],
  });
  get tutorOptions(): { value: number; label: string }[] {
    return [
      { value: 0, label: this.i18n.t('select') },
      ...this.tutors().map((t) => ({ value: t.id, label: t.nombre + ' ' + t.apellido })),
    ];
  }
  get subjectOptions(): { value: number; label: string }[] {
    return [
      { value: 0, label: this.i18n.t('select') },
      ...this.subjects().map((m) => ({
        value: m.id,
        label: m.codigoMateria + ' · ' + m.nombreMateria,
      })),
    ];
  }
  get modes(): { value: string; label: string }[] {
    return ['VIRTUAL', 'PRESENCIAL'].map((value) => ({
      value,
      label: this.i18n.t(value as 'VIRTUAL' | 'PRESENCIAL'),
    }));
  }
  subject(id: number): string {
    const item = this.subjects().find((s) => s.id === id);
    return item ? item.nombreMateria : '#' + id;
  }
  tutor(id: number): string {
    const item = this.tutors().find((t) => t.id === id);
    return item ? item.nombre + ' ' + item.apellido : '#' + id;
  }
  ngOnInit(): void {
    this.form.controls.tutorId.valueChanges.pipe(
      startWith(this.form.controls.tutorId.value),
      switchMap((id) => {
        this.tutorSchedule.set([]);
        this.scheduleError.set('');
        this.scheduleLoading.set(!!id);
        return id ? this.api.listHorarios(Number(id)).pipe(
          catchError((error) => {
            this.scheduleError.set(this.api.error(error));
            return of([]);
          }),
        ) : of([]);
      }),
      takeUntilDestroyed(this.scheduleDestroy),
    ).subscribe((horarios) => {
      this.tutorSchedule.set(horarios.filter((h) => h.estaActivo)
        .sort((a, b) => a.diaSemana - b.diaSemana || a.horaInicio.localeCompare(b.horaInicio)));
      this.scheduleLoading.set(false);
    });
    this.load();
  }
  load(): void {
    this.request(
      forkJoin({
        items: this.api.listSesiones(),
        tutors: this.api.listTutores(),
        subjects: this.api.listMaterias(),
      }),
      (data) => {
        this.items.set(data.items);
        this.tutors.set(data.tutors);
        this.subjects.set(data.subjects);
      },
    );
  }
  openBooking(): void {
    this.bookingDialog?.nativeElement.showModal();
    document.getElementById('booking-tutor')?.focus();
  }
  closeBooking(): void {
    if (this.bookingDialog?.nativeElement.open) this.bookingDialog.nativeElement.close();
    this.form.reset();
    this.invalidDate.set(false);
  }
  reserve(): void {
    if (!this.valid(this.form)) return;
    const raw = this.form.getRawValue();
    const localDateTime = raw.fechaHora.length === 16 ? raw.fechaHora + ':00' : raw.fechaHora;
    const date = Date.parse(localDateTime + '-06:00');
    this.invalidDate.set(!Number.isFinite(date) || date <= Date.now());
    if (this.invalidDate()) return;
    const body = {
      ...raw,
      tutorId: Number(raw.tutorId),
      materiaId: Number(raw.materiaId),
      duracionMinutos: Number(raw.duracionMinutos),
      fechaHora: localDateTime,
    };
    this.request(
      this.api.reserve(body),
      (item) => {
        this.items.update((items) => [...items, item]);
        this.closeBooking();
        this.status.set('');
      },
      true,
    );
  }
  private replaceItem(updated: Sesion): void {
    this.items.update((items) => items.map((s) => (s.id === updated.id ? updated : s)));
  }
  confirmSession(item: Sesion): void {
    this.request(this.api.confirmarSesion(item.id), (updated) => this.replaceItem(updated), true);
  }
  async rejectSession(item: Sesion): Promise<void> {
    if (await this.ask(this.i18n.t('confirmReject')))
      this.request(this.api.rechazarSesion(item.id), (updated) => this.replaceItem(updated), true);
  }
  startSession(item: Sesion): void {
    this.request(this.api.iniciarSesion(item.id), (updated) => this.replaceItem(updated), true);
  }
  openFinish(item: Sesion): void {
    this.finishing.set(item);
    this.finishForm.reset({ resumen: item.resumen ?? '' });
    this.finishDialog?.nativeElement.showModal();
    document.getElementById('finish-summary')?.focus();
  }
  closeFinish(): void {
    if (this.finishDialog?.nativeElement.open) this.finishDialog.nativeElement.close();
    this.finishing.set(null);
    this.finishForm.reset();
  }
  finishSession(): void {
    const target = this.finishing();
    if (!target || !this.valid(this.finishForm)) return;
    const resumen = this.finishForm.getRawValue().resumen.trim();
    this.request(
      this.api.finalizarSesion(target.id, resumen),
      (updated) => {
        this.replaceItem(updated);
        this.closeFinish();
      },
      true,
    );
  }
  async cancel(item: Sesion): Promise<void> {
    if (await this.ask(this.i18n.t('confirmCancel')))
      this.request(this.api.cancel(item.id), (updated) => this.replaceItem(updated), true);
  }
}
