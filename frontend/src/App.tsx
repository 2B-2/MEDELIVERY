import { useEffect, useState } from 'react';
import LandingPage from './components/LandingPage';
import LoginPage from './components/LoginPage';
import MainPage from './components/MainPage';
import DiaryWritePage from './components/DiaryWritePage';
import DiaryListPage from './components/DiaryListPage';
import TimeCapsuleListPage from './components/TimeCapsuleListPage';
import TimeCapsuleWritePage from './components/TimeCapsuleWritePage';
import AutobiographyPage from './components/AutobiographyPage';
import AutobiographyInterviewPage from './components/AutobiographyInterviewPage';
import AutobiographyEditPage from './components/AutobiographyEditPage';
import ProfilePage from './components/ProfilePage';
import ProfileEditPage from './components/ProfileEditPage';
import RecipientArchivePage from './components/RecipientArchivePage';

const API_BASE_URL = 'http://medelivery.duckdns.org/api';

const PUBLIC_ROUTES = ['/', '/login', '/recipient-archive'];

function getInitialRoute(): string {
  const path = window.location.pathname;
  const token = localStorage.getItem('accessToken');

  if (path === '/recipient-archive') {
    return '/recipient-archive';
  }

  // 비로그인 상태일 때: 첫 접속('/')은 비로그인 첫 화면(LandingPage)으로 진입
  if (!token) {
    if (path === '/login') return '/login';
    return '/';
  }

  // 로그인 상태일 때: '/', '/login' 접속 시 메인 아카이브('/main')로 이동
  if (!path || path === '/' || path === '/login') {
    return '/main';
  }

  return path;
}

function App() {
  const [route, setRoute] = useState<string>(getInitialRoute);

  const navigate = (path: string) => {
    if (window.location.pathname !== path) {
      window.history.pushState({}, '', path);
    }
    setRoute(path);
  };

  useEffect(() => {
    const handlePopState = () => {
      const currentPath = window.location.pathname || '/';
      const token = localStorage.getItem('accessToken');
      if (!token && !PUBLIC_ROUTES.includes(currentPath)) {
        setRoute('/login');
        return;
      }
      setRoute(currentPath);
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const handleLogout = async () => {
    const token = localStorage.getItem('accessToken');
    if (token) {
      try {
        await fetch(`${API_BASE_URL}/auth/logout`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });
      } catch {
        // 로그아웃 API 네트워크 오류 시에도 클라이언트 세션은 즉시 만료 처리
      }
    }

    localStorage.removeItem('accessToken');
    localStorage.removeItem('user');
    navigate('/');
  };

  if (route === '/') {
    const token = localStorage.getItem('accessToken');
    if (!token) {
      return <LandingPage onNavigate={navigate} />;
    }
    return <MainPage onLogout={handleLogout} onNavigate={navigate} />;
  }

  if (route === '/login') {
    return <LoginPage onLoginSuccess={() => navigate('/main')} />;
  }

  if (route === '/diaries/new') {
    return <DiaryWritePage onLogout={handleLogout} onNavigate={navigate} />;
  }

  if (route === '/diaries') {
    return <DiaryListPage onLogout={handleLogout} onNavigate={navigate} />;
  }

  if (route === '/time-capsules/new') {
    return <TimeCapsuleWritePage onLogout={handleLogout} onNavigate={navigate} />;
  }

  if (route === '/time-capsules') {
    return <TimeCapsuleListPage onLogout={handleLogout} onNavigate={navigate} />;
  }

  if (route === '/interviews/chat') {
    return (
      <AutobiographyInterviewPage
        onLogout={handleLogout}
        onNavigate={navigate}
      />
    );
  }

  if (route === '/interviews/edit') {
    return (
      <AutobiographyEditPage
        onLogout={handleLogout}
        onNavigate={navigate}
      />
    );
  }

  if (route === '/interviews') {
    return <AutobiographyPage onLogout={handleLogout} onNavigate={navigate} />;
  }

  if (route === '/profile/edit') {
    return <ProfileEditPage onLogout={handleLogout} onNavigate={navigate} />;
  }

  if (route === '/profile') {
    return <ProfilePage onLogout={handleLogout} onNavigate={navigate} />;
  }

  if (route === '/recipient-archive') {
    return <RecipientArchivePage onLogout={handleLogout} onNavigate={navigate} />;
  }

  return <MainPage onLogout={handleLogout} onNavigate={navigate} />;
}

export default App;