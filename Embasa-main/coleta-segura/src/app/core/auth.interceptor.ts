import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { AuthService } from './auth.service';

/** Anexa o token da sessão e leva ao login quando a sessão expira. */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const token = auth.token();
  const comToken = token && !req.headers.has('Authorization') ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : req;
  return next(comToken).pipe(
    catchError((e: unknown) => {
      const rotaAuth = req.url.startsWith('/api/auth/');
      if (e instanceof HttpErrorResponse && e.status === 401 && !rotaAuth && auth.logado()) {
        auth.limpar();
        router.navigateByUrl('/login');
      }
      return throwError(() => e);
    }),
  );
};
