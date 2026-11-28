import { inject } from '@angular/core';
import { Router, CanActivateFn } from '@angular/router';
import { AuthService } from '../services/auth';

export const authGuard: CanActivateFn = () => {
  const auth = inject(AuthService);

  if (auth.isAuthenticated()) {
    return true;
  }

  // Token presente pero caducado: se cierra la sesión con aviso; la redirección la hace el UrlTree.
  if (auth.getToken()) {
    auth.expireSession(false);
  }
  return inject(Router).createUrlTree(['/login']);
};
