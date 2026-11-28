import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { FormControl, Validators } from '@angular/forms';
import { ApiService } from './api.service';
import { IdentityService } from './identity.service';
import { I18nService } from '../../i18n/i18n.service';
import { API_URL } from '../../core/models/auth.models';
import { FieldComponent } from '../../shared/hub/field.component';
import { integer } from '../../shared/hub/page';
import { Sesion } from './models';

describe('ApiService y validaciones con API real', () => {
  let api: ApiService;
  let http: HttpTestingController;
  let currentUser: { id: number } | null;
  let currentRole: 'ESTUDIANTE' | 'TUTOR' | 'COORDINADOR' | null;

  beforeEach(() => {
    currentUser = { id: 1 };
    currentRole = 'ESTUDIANTE';
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: IdentityService,
          useValue: { demo: false, user: () => currentUser, role: () => currentRole },
        },
        { provide: I18nService, useValue: { t: (key: string) => key } },
      ],
    });
    api = TestBed.inject(ApiService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('consulta los horarios por tutor y los combina', () => {
    let ids: number[] = [];
    api.listHorarios().subscribe((items) => (ids = items.map((item) => item.id)));
    http.expectOne(API_URL + '/usuarios/tutores').flush([{ id: 2 }, { id: 4 }]);
    http.expectOne(API_URL + '/disponibilidades?tutorId=2').flush([{ id: 10 }]);
    http.expectOne(API_URL + '/disponibilidades?tutorId=4').flush([{ id: 20 }]);
    expect(ids).toEqual([10, 20]);
  });

  it('devuelve una lista vacia cuando no hay tutores', () => {
    let result: unknown;
    api.listHorarios().subscribe((items) => (result = items));
    http.expectOne(API_URL + '/usuarios/tutores').flush([]);
    expect(result).toEqual([]);
  });

  it('convierte la evaluacion individual a la lista usada por la pantalla', () => {
    let result: unknown;
    api.listEvaluaciones(2).subscribe((items) => (result = items));
    http.expectOne(API_URL + '/sesiones/2/evaluacion').flush({ id: 7, sesionId: 2 });
    expect(result).toEqual([{ id: 7, sesionId: 2 }]);
  });

  it('permite mostrar una sesion que todavia no tiene evaluacion', () => {
    let result: unknown;
    api.listEvaluaciones(2).subscribe((items) => (result = items));
    http
      .expectOne(API_URL + '/sesiones/2/evaluacion')
      .flush({}, { status: 404, statusText: 'Not Found' });
    expect(result).toEqual([]);
  });

  it('no oculta errores de permisos al consultar evaluaciones', () => {
    let status = 0;
    api.listEvaluaciones(2).subscribe({ error: (error) => (status = error.status) });
    http
      .expectOne(API_URL + '/sesiones/2/evaluacion')
      .flush({}, { status: 403, statusText: 'Forbidden' });
    expect(status).toBe(403);
  });

  it('envia la evaluacion a la ruta del backend', () => {
    const body = { calificacionEstrellas: 5, comentario: 'Bien' };
    api.evaluate(2, body).subscribe();
    const req = http.expectOne(API_URL + '/sesiones/2/evaluacion');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual(body);
    req.flush({ id: 7, ...body });
  });

  it('cancela utilizando la ruta del backend', () => {
    api.cancel(2).subscribe();
    const req = http.expectOne(API_URL + '/sesiones/2/cancelar');
    expect(req.request.method).toBe('PATCH');
    req.flush({ id: 2, estado: 'CANCELLED' });
  });

  it('muestra el detalle real de ProblemDetail cuando el backend devuelve error', () => {
    const err = new HttpErrorResponse({
      status: 400,
      error: { detail: 'La sesion debe quedar dentro de un horario activo del tutor' },
    });
    expect(api.error(err)).toBe('La sesion debe quedar dentro de un horario activo del tutor');
  });

  it('aplica las reglas de rol y anticipacion en canCancel', () => {
    const future = new Date(Date.now() + 4 * 3600_000).toISOString();
    const requested: Sesion = {
      id: 1,
      estudianteId: 1,
      tutorId: 2,
      materiaId: 1,
      fechaHora: future,
      duracionMinutos: 60,
      estado: 'REQUESTED',
      modalidad: 'VIRTUAL',
      resumen: '',
    };
    currentUser = { id: 1 };
    expect(api.canCancel(requested)).toBe(true);
    currentUser = { id: 2 };
    expect(api.canCancel(requested)).toBe(false);
    expect(api.canCancel({ ...requested, estado: 'CONFIRMED' })).toBe(true);
    currentUser = { id: 3 };
    expect(api.canCancel({ ...requested, estado: 'CONFIRMED' })).toBe(false);
  });

  it('ejecuta el ciclo de vida del tutor contra las rutas del backend', () => {
    api.confirmarSesion(5).subscribe();
    let req = http.expectOne(API_URL + '/sesiones/5/confirmar');
    expect(req.request.method).toBe('PATCH');
    req.flush({ id: 5, estado: 'CONFIRMED' });

    api.rechazarSesion(5).subscribe();
    req = http.expectOne(API_URL + '/sesiones/5/rechazar');
    expect(req.request.method).toBe('PATCH');
    req.flush({ id: 5, estado: 'REJECTED' });

    api.iniciarSesion(5).subscribe();
    req = http.expectOne(API_URL + '/sesiones/5/iniciar');
    expect(req.request.method).toBe('PATCH');
    req.flush({ id: 5, estado: 'IN_SESSION' });

    api.finalizarSesion(5, '  Repasamos JPA y JWT  ').subscribe();
    req = http.expectOne(API_URL + '/sesiones/5/finalizar');
    expect(req.request.method).toBe('PATCH');
    expect(req.request.body).toEqual({ resumen: 'Repasamos JPA y JWT' });
    req.flush({ id: 5, estado: 'COMPLETED', resumen: 'Repasamos JPA y JWT' });
  });

  it('habilita canRespond, canStart y canFinish solo para el tutor asignado y el estado correcto', () => {
    const base: Sesion = {
      id: 10,
      estudianteId: 1,
      tutorId: 2,
      materiaId: 1,
      fechaHora: '2026-12-01T10:00:00',
      duracionMinutos: 60,
      estado: 'REQUESTED',
      modalidad: 'VIRTUAL',
      resumen: '',
    };
    currentRole = 'TUTOR';
    currentUser = { id: 2 };
    expect(api.canRespond(base)).toBe(true);
    expect(api.canStart({ ...base, estado: 'CONFIRMED' })).toBe(true);
    expect(api.canFinish({ ...base, estado: 'IN_SESSION' })).toBe(true);

    currentUser = { id: 99 };
    expect(api.canRespond(base)).toBe(false);
    expect(api.canStart({ ...base, estado: 'CONFIRMED' })).toBe(false);
    expect(api.canFinish({ ...base, estado: 'IN_SESSION' })).toBe(false);

    currentRole = 'ESTUDIANTE';
    currentUser = { id: 1 };
    expect(api.canRespond(base)).toBe(false);
  });

  it('mantiene valor numerico en FieldComponent type="number" y pasa el validador integer', () => {
    const control = new FormControl<number | null>(60, [
      Validators.required,
      Validators.min(15),
      Validators.max(240),
      integer,
    ]);
    const fixture = TestBed.createComponent(FieldComponent);
    fixture.componentRef.setInput('control', control);
    fixture.componentRef.setInput('fieldId', 'booking-duration');
    fixture.componentRef.setInput('label', 'Duracion');
    fixture.componentRef.setInput('type', 'number');
    fixture.detectChanges();

    const input = fixture.nativeElement.querySelector('input') as HTMLInputElement;
    input.value = '90';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    expect(typeof control.value).toBe('number');
    expect(control.value).toBe(90);
    expect(control.valid).toBe(true);

    input.value = '45.5';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(control.hasError('integer')).toBe(true);
  });
});
