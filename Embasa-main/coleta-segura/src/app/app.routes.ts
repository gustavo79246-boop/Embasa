import { inject } from '@angular/core';
import { CanActivateFn, Router, Routes } from '@angular/router';
import { AuthService } from './core/auth.service';
import { DataService } from './core/data.service';
import { Shell } from './shared/shell';

const autenticado: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const data = inject(DataService);
  const router = inject(Router);
  if (!auth.logado()) return router.createUrlTree(['/login']);
  if (!data.carregado()) {
    try { await data.carregar(); } catch { auth.limpar(); return router.createUrlTree(['/login']); }
  }
  return true;
};
const soGestor: CanActivateFn = () => (inject(AuthService).gestor() ? true : inject(Router).createUrlTree(['/inicio']));
const inicial: CanActivateFn = () => inject(Router).createUrlTree([inject(AuthService).gestor() ? '/painel' : '/inicio']);

export const routes: Routes = [
  { path: 'login', loadComponent: () => import('./pages/login').then((m) => m.LoginPage), title: 'Entrar · ColetaSegura' },
  { path: 'recuperar', loadComponent: () => import('./pages/recuperar').then((m) => m.RecuperarPage), title: 'Recuperar acesso · ColetaSegura' },
  {
    path: '',
    component: Shell,
    canActivate: [autenticado],
    children: [
      { path: 'inicio', loadComponent: () => import('./pages/inicio').then((m) => m.InicioPage), title: 'Início · ColetaSegura' },
      { path: 'painel', loadComponent: () => import('./pages/painel').then((m) => m.PainelPage), title: 'Painel · ColetaSegura' },
      { path: 'equipe', canActivate: [soGestor], loadComponent: () => import('./pages/equipe').then((m) => m.EquipePage), title: 'Equipe · ColetaSegura' },
      { path: 'mapa', loadComponent: () => import('./pages/mapa').then((m) => m.MapaPage), title: 'Mapa dos pontos · ColetaSegura' },
      { path: 'ponto/:id', loadComponent: () => import('./pages/ponto').then((m) => m.PontoPage), title: 'Detalhe do ponto · ColetaSegura' },
      { path: 'coleta/:id', loadComponent: () => import('./pages/coleta').then((m) => m.ColetaPage), title: 'Leituras de campo · ColetaSegura' },
      { path: 'confirmacao/:coletaId', loadComponent: () => import('./pages/confirmacao').then((m) => m.ConfirmacaoPage), title: 'Coleta registrada · ColetaSegura' },
      { path: 'historico', loadComponent: () => import('./pages/historico').then((m) => m.HistoricoPage), title: 'Histórico · ColetaSegura' },
      { path: 'perfil', loadComponent: () => import('./pages/perfil').then((m) => m.PerfilPage), title: 'Perfil · ColetaSegura' },
      { path: 'qr', loadComponent: () => import('./pages/qr').then((m) => m.QrPage), title: 'Escanear QR Code · ColetaSegura' },
      { path: '', pathMatch: 'full', canActivate: [inicial], children: [] },
    ],
  },
  { path: '**', redirectTo: '' },
];
