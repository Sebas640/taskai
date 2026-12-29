import { Routes } from '@angular/router';
import { LandingComponent } from './components/landing/landing';
import { LoginComponent } from './components/auth/login';
import { RegisterComponent } from './components/auth/register';
import { RecuperarComponent } from './components/auth/recuperar';
import { RestablecerComponent } from './components/auth/restablecer';
import { TaskListComponent } from './components/task-list/task-list';
import { authGuard } from './guards/auth.guard';
import { portadaGuard } from './services/app-nativa';

export const routes: Routes = [
  { path: '', component: LandingComponent, canActivate: [portadaGuard] }, // Carga la Landing Page como página de inicio
  { path: 'login', component: LoginComponent },
  { path: 'register', component: RegisterComponent },
  { path: 'recuperar', component: RecuperarComponent },     // "¿Olvidaste tu contraseña?"
  { path: 'restablecer', component: RestablecerComponent }, // enlace del correo (?token=…)
  {
    path: 'tasks',
    component: TaskListComponent,
    canActivate: [authGuard]
  },
  { path: '**', redirectTo: '' } // Cualquier ruta no encontrada redirige a la Landing
];
