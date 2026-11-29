import { Component, OnInit, computed, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { HubPage } from '../../shared/hub/page';
import { FeedbackComponent } from '../../shared/hub/feedback.component';
import { CalificacionTutor, Tutor } from './models';
import { catchError, forkJoin, map, of, switchMap } from 'rxjs';
import { DecimalPipe } from '@angular/common';
@Component({
  selector: 'app-tutores',
  imports: [RouterLink, FeedbackComponent, DecimalPipe],
  templateUrl: './tutores.component.html',
})
export class TutoresComponent extends HubPage implements OnInit {
  readonly items = signal<(Tutor & { calificacion: CalificacionTutor | null })[]>([]);
  readonly query = signal('');
  readonly filtered = computed(() =>
    this.items().filter((t) =>
      (t.nombre + ' ' + t.apellido)
        .toLocaleLowerCase()
        .includes(this.query().trim().toLocaleLowerCase()),
    ),
  );
  ngOnInit(): void {
    this.load();
  }
  load(): void {
    this.request(this.api.listTutores().pipe(
      switchMap((tutores) => tutores.length ? forkJoin(tutores.map((tutor) =>
        this.api.getCalificacionTutor(tutor.id).pipe(
          map((calificacion) => ({ ...tutor, calificacion })),
          catchError(() => of({ ...tutor, calificacion: null })),
        ),
      )) : of([])),
    ), (items) => this.items.set(items));
  }
}
