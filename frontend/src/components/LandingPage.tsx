import { useEffect, useState } from 'react';

const API_BASE_URL = 'http://medelivery.duckdns.org/api';

interface LandingPageProps {
  onNavigate: (path: string) => void;
}

interface PreviewArchiveCard {
  id: number;
  category: '일기' | '타임캡슐' | '자서전';
  title: string;
  excerpt: string;
  date: string;
  coverBg: string;
  iconType: 'feather' | 'capsule' | 'book';
}

const PREVIEW_CARDS: PreviewArchiveCard[] = [
  {
    id: 1,
    category: '일기',
    title: '오랜만에 만난 우리',
    excerpt: '오후 햇살이 창가에 길게 머물던 날, 오래전 이야기를 꺼내며 한참을 웃었다.',
    date: '2026. 11. 18',
    coverBg: 'bg-[#DFB99B]',
    iconType: 'feather',
  },
  {
    id: 2,
    category: '타임캡슐',
    title: '어른의 나에게',
    excerpt: '지금의 고민들이 훗날 어떤 의미로 남아 있을지 궁금해하며 조심스레 적어 내려간 편지.',
    date: '2027. 01. 01 개봉 예정',
    coverBg: 'bg-[#DEC49B]',
    iconType: 'capsule',
  },
  {
    id: 3,
    category: '자서전',
    title: '나의 타임캡슐 스무 살',
    excerpt: '처음 혼자 서울로 올라오던 기차 안에서의 설렘과 두려움이 교차하던 그날의 기억.',
    date: 'CHAPTER 01 · 10~20대',
    coverBg: 'bg-[#B9C1A8]',
    iconType: 'book',
  },
  {
    id: 4,
    category: '일기',
    title: '봄을 기다리는 오후',
    excerpt: '차가운 바람 끝에서 조금씩 느껴지는 계절의 변화를 기록해 둔 조용한 산책길.',
    date: '2026. 11. 22',
    coverBg: 'bg-[#D6AD9C]',
    iconType: 'feather',
  },
  {
    id: 5,
    category: '타임캡슐',
    title: '우리의 10주년',
    excerpt: '함께 걸어온 시간들을 돌아보며 다음 십 년을 약속했던 따뜻한 저녁의 기록.',
    date: '2028. 05. 15 개봉 예정',
    coverBg: 'bg-[#C4A688]',
    iconType: 'capsule',
  },
  {
    id: 6,
    category: '자서전',
    title: '어린 날의 이유',
    excerpt: '작은 골목길 끝에서 바라보던 노을과 그 시절 내가 품었던 첫 번째 꿈에 대하여.',
    date: 'CHAPTER 02 · 30~40대',
    coverBg: 'bg-[#A6B2B5]',
    iconType: 'book',
  },
];

export default function LandingPage({ onNavigate }: LandingPageProps) {
  const [isServerConnected, setIsServerConnected] = useState<boolean | null>(null);

  // 백엔드 API 연동: 서버 연결 확인 및 저장된 로그인 토큰 유효성 검증
  useEffect(() => {
    const controller = new AbortController();

    const syncBackendSession = async () => {
      const token = localStorage.getItem('accessToken');

      // 1. 기존 토큰이 있으면 백엔드에 유효성 검증 후 유효 시 메인으로 이동
      if (token) {
        try {
          const authRes = await fetch(`${API_BASE_URL}/diaries`, {
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            signal: controller.signal,
          });

          if (authRes.ok) {
            setIsServerConnected(true);
            onNavigate('/main');
            return;
          }

          if (authRes.status === 401) {
            localStorage.removeItem('accessToken');
            localStorage.removeItem('user');
          }
          setIsServerConnected(true);
        } catch {
          if (!controller.signal.aborted) {
            setIsServerConnected(false);
          }
        }
        return;
      }

      // 2. 비로그인 상태일 때 백엔드 헬스체크 API 호출
      try {
        const healthRes = await fetch(`${API_BASE_URL}/health`, {
          signal: controller.signal,
        });
        if (!controller.signal.aborted) {
          setIsServerConnected(healthRes.ok);
        }
      } catch {
        if (!controller.signal.aborted) {
          setIsServerConnected(false);
        }
      }
    };

    void syncBackendSession();

    return () => controller.abort();
  }, [onNavigate]);

  const goToLogin = () => {
    window.history.pushState({}, '', '/login');
    onNavigate('/login');
  };

  const renderCardIcon = (type: PreviewArchiveCard['iconType']) => {
    if (type === 'feather') {
      return (
        <svg className="w-5 h-5 text-[#6E4F33]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
          <path d="M20.24 12.24a6 6 0 0 0-8.49-8.49L5 10.5V19h8.5z" />
          <line x1="16" y1="8" x2="2" y2="22" />
        </svg>
      );
    }
    if (type === 'capsule') {
      return (
        <svg className="w-5 h-5 text-[#6E4F33]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
          <rect x="4" y="11" width="16" height="10" rx="2" />
          <path d="M8 11V7a4 4 0 0 1 8 0v4" />
        </svg>
      );
    }
    return (
      <svg className="w-5 h-5 text-[#6E4F33]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
        <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
      </svg>
    );
  };

  return (
    <div className="min-h-screen w-full bg-[#FAF6F0] text-[#2C221A] flex flex-col font-['Noto_Sans_KR',sans-serif]">
      {/* 1. 상단 고정 헤더 (오른쪽 위 '로그인' 버튼 & 메뉴 클릭 시 로그인 이동) */}
      <header className="sticky top-0 z-30 w-full bg-[#FAF6F0]/95 backdrop-blur-sm border-b border-[#E8E1D9]">
        <div className="max-w-[1140px] mx-auto px-5 sm:px-8 h-16 flex items-center justify-between">
          {/* 왼쪽 로고 */}
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="flex items-center gap-2.5 cursor-pointer"
          >
            <div className="w-7 h-7 rounded-full bg-[#9B7348] flex items-center justify-center text-[#FAF6F0] shadow-xs">
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <path d="M20.24 12.24a6 6 0 0 0-8.49-8.49L5 10.5V19h8.5z" />
                <line x1="16" y1="8" x2="2" y2="22" />
              </svg>
            </div>
            <span className="font-['Noto_Serif_KR',serif] text-[15px] font-bold tracking-wider text-[#2C221A]">
              MEDELIVERY
            </span>
          </button>

          {/* 중앙 네비게이션 메뉴 (클릭 시 로그인 페이지로 이동) */}
          <nav className="hidden md:flex items-center gap-8 text-[13px] font-medium">
            <button
              type="button"
              onClick={goToLogin}
              className="flex items-center gap-1.5 text-[#2C221A] font-semibold border-b-2 border-[#9B7348] py-5 cursor-pointer"
            >
              <svg className="w-3.5 h-3.5 text-[#9B7348]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <rect x="3" y="3" width="18" height="18" rx="2" />
                <line x1="3" y1="9" x2="21" y2="9" />
              </svg>
              아카이브
            </button>

            <button
              type="button"
              onClick={goToLogin}
              className="flex items-center gap-1.5 text-[#7D6E60] hover:text-[#2C221A] transition-colors py-5 cursor-pointer"
            >
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M12 20h9" />
                <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
              </svg>
              일기
            </button>

            <button
              type="button"
              onClick={goToLogin}
              className="flex items-center gap-1.5 text-[#7D6E60] hover:text-[#2C221A] transition-colors py-5 cursor-pointer"
            >
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                <path d="M7 11V7a5 5 0 0 1 10 0v4" />
              </svg>
              타임캡슐
            </button>

            <button
              type="button"
              onClick={goToLogin}
              className="flex items-center gap-1.5 text-[#7D6E60] hover:text-[#2C221A] transition-colors py-5 cursor-pointer"
            >
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
                <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
              </svg>
              자서전
            </button>
          </nav>

          {/* 오른쪽 위 회원 영역 -> '로그인' 버튼 */}
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={goToLogin}
              className="h-9 px-4 rounded-full bg-[#9B7348] hover:bg-[#87623B] text-white text-xs font-semibold shadow-2xs transition-colors cursor-pointer"
            >
              로그인
            </button>
          </div>
        </div>
      </header>

      {/* 2. 메인 본문 */}
      <main className="flex-1 w-full max-w-[1040px] mx-auto px-5 sm:px-8 py-8 sm:py-10">
        {/* 상단 배너 ('로그인 시 이용 가능' 안내 및 클릭 시 로그인 이동) */}
        <section className="relative overflow-hidden rounded-3xl bg-gradient-to-r from-[#EFE3D2] via-[#F4EAE0] to-[#EADBC8] border border-[#E5D8C6] p-7 sm:p-10 mb-10 shadow-2xs">
          <div className="max-w-xl">
            <div className="flex flex-wrap items-center gap-2 mb-3">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FAF6F0]/90 border border-[#DFD1BE] text-[11px] font-semibold text-[#9B7348]">
                <span>🔒</span>
                <span>로그인 시 이용 가능</span>
              </span>

              {isServerConnected === false && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#FCEEEA] border border-[#F3D1C8] text-[11px] font-medium text-[#A84A3A]">
                  서버 연결 점검 중
                </span>
              )}
            </div>

            <h1 className="font-['Noto_Serif_KR',serif] text-2xl sm:text-[30px] font-bold text-[#2C221A] leading-snug mb-2.5">
              로그인 시 이용 가능합니다.
            </h1>

            <p className="text-xs sm:text-sm text-[#6E5D4F] leading-relaxed mb-6">
              소중한 일기와 미래로 보내는 타임캡슐, AI와 함께 쓰는 나만의 자서전까지.
              <br className="hidden sm:inline" />
              로그인 후 당신만의 인생 아카이브를 안전하게 기록해 보세요.
            </p>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={goToLogin}
                className="h-10 px-5 rounded-xl bg-[#9B7348] hover:bg-[#87623B] text-white text-xs font-semibold flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
              >
                <span>✎</span>
                <span>오늘의 일기 쓰기</span>
              </button>

              <button
                type="button"
                onClick={goToLogin}
                className="h-10 px-5 rounded-xl bg-[#FAF6F0] hover:bg-white border border-[#DFD1BE] text-[#3E2D1E] text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <span>⧖</span>
                <span>타임캡슐 만들기</span>
              </button>
            </div>
          </div>
        </section>

        {/* 나의 아카이브 헤더 & 필터 바 */}
        <section>
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-5">
            <div>
              <p className="text-[10px] font-bold tracking-[0.14em] text-[#9B7348] uppercase mb-1">
                MY MEMORIES
              </p>
              <h2 className="font-['Noto_Serif_KR',serif] text-xl sm:text-2xl font-bold text-[#2C221A]">
                나의 아카이브
              </h2>
            </div>

            {/* 검색창 (클릭 시 로그인 이동) */}
            <div
              onClick={goToLogin}
              className="w-full sm:w-64 h-9 px-3.5 rounded-full bg-white/80 border border-[#E6DDD0] flex items-center gap-2 text-xs text-[#9E8E7E] cursor-pointer"
            >
              <span>🔍</span>
              <span>기억 검색하기...</span>
            </div>
          </div>

          {/* 카테고리 탭 */}
          <div className="flex items-center gap-2 mb-6 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={goToLogin}
              className="px-3.5 py-1.5 rounded-full bg-[#2C221A] text-white text-xs font-semibold cursor-pointer"
            >
              전체 6
            </button>
            <button
              type="button"
              onClick={goToLogin}
              className="px-3.5 py-1.5 rounded-full bg-[#F3ECE1] text-[#6E5D4F] text-xs font-medium cursor-pointer"
            >
              일기 2
            </button>
            <button
              type="button"
              onClick={goToLogin}
              className="px-3.5 py-1.5 rounded-full bg-[#F3ECE1] text-[#6E5D4F] text-xs font-medium cursor-pointer"
            >
              타임캡슐 2
            </button>
            <button
              type="button"
              onClick={goToLogin}
              className="px-3.5 py-1.5 rounded-full bg-[#F3ECE1] text-[#6E5D4F] text-xs font-medium cursor-pointer"
            >
              자서전 2
            </button>
          </div>

          {/* 나의 아카이브 아래 카드 목록 — 블러(Blur) 처리 영역 */}
          <div className="relative rounded-3xl overflow-hidden">
            {/* 블러 처리된 2열 아카이브 카드 프리뷰 */}
            <div
              aria-hidden="true"
              className="grid grid-cols-1 md:grid-cols-2 gap-4 filter blur-[6px] opacity-75 select-none pointer-events-none"
            >
              {PREVIEW_CARDS.map((card) => (
                <article
                  key={card.id}
                  className="p-4 rounded-2xl bg-[#FCF9F4] border border-[#E8E0D4] flex items-center gap-4"
                >
                  <div
                    className={`w-20 h-24 rounded-xl ${card.coverBg} shrink-0 flex items-center justify-center`}
                  >
                    {renderCardIcon(card.iconType)}
                  </div>

                  <div className="min-w-0 flex-1">
                    <span className="inline-block px-2 py-0.5 rounded-md bg-[#F2E9DC] text-[#9B7348] text-[10px] font-semibold mb-1.5">
                      {card.category}
                    </span>
                    <h3 className="font-['Noto_Serif_KR',serif] text-base font-bold text-[#2C221A] truncate mb-1">
                      {card.title}
                    </h3>
                    <p className="text-xs text-[#6E5D4F] line-clamp-2 leading-relaxed mb-2">
                      {card.excerpt}
                    </p>
                    <p className="text-[11px] text-[#9E8E7E]">{card.date}</p>
                  </div>
                </article>
              ))}
            </div>

            {/* 블러 영역 위 로그인 유도 오버레이 */}
            <div className="absolute inset-0 bg-[#FAF6F0]/35 flex flex-col items-center justify-center p-6 text-center">
              <div className="max-w-sm w-full rounded-2xl bg-[#FCF9F4]/95 border border-[#E2D5C3] p-6 shadow-md">
                <div className="w-10 h-10 rounded-full bg-[#EFE5D6] text-[#9B7348] mx-auto mb-3 flex items-center justify-center text-base">
                  🔒
                </div>
                <h3 className="font-['Noto_Serif_KR',serif] text-base font-bold text-[#2C221A] mb-1.5">
                  로그인 시 이용 가능합니다
                </h3>
                <p className="text-xs text-[#7D6E60] leading-relaxed mb-4">
                  나의 아카이브와 기록된 이야기들은 로그인 후 안전하게 열람할 수 있습니다.
                </p>
                <button
                  type="button"
                  onClick={goToLogin}
                  className="w-full h-10 rounded-xl bg-[#9B7348] hover:bg-[#87623B] text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  로그인하고 아카이브 열기
                </button>
              </div>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}