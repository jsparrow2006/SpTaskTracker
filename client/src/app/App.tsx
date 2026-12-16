import { useEffect } from 'react';
import { Route, Routes } from 'react-router-dom';
import { useAuthStore } from '../stores/authStore';
import { AuthScreen } from '../components/auth/AuthScreen';
import { InvitePage } from '../pages/InvitePage';
import { AppRoutes } from './AppRoutes';
import { Toaster } from '../components/ui/Toaster';
import styles from './App.module.scss';

/**
 * Гейт приложения: splash при проверке сессии, дальше — маршруты.
 *
 * Публичной регистрации нет: пока в системе нет ни одного аккаунта,
 * показывается форма создания первого пользователя; новые аккаунты создаются
 * по приглашению (публичный маршрут `/invite/:token` работает и без входа)
 * или CLI `create-user`.
 */
export function App(): React.JSX.Element {
  const status = useAuthStore((state) => state.status);
  const checkSession = useAuthStore((state) => state.checkSession);
  const checkSetup = useAuthStore((state) => state.checkSetup);

  useEffect(() => {
    void checkSession();
  }, [checkSession]);

  useEffect(() => {
    if (status === 'guest') void checkSetup();
  }, [status, checkSetup]);

  if (status === 'loading') {
    return (
      <div className={styles.splash} role="status" aria-live="polite">
        <div className={styles.spinner} aria-hidden="true" />
        <span>Загрузка…</span>
      </div>
    );
  }

  return (
    <>
      {status === 'authed' ? (
        <AppRoutes />
      ) : (
        // Гостевые маршруты: приглашение открыто и без входа, остальное — вход
        // (или форма первого пользователя, если аккаунтов ещё нет).
        <Routes>
          <Route path="/invite/:token" element={<InvitePage />} />
          <Route path="*" element={<AuthScreen />} />
        </Routes>
      )}
      <Toaster />
    </>
  );
}
