import { useEffect, useMemo, useRef, useState } from 'react';

const API_BASE_URL = 'http://medelivery.duckdns.org/api';

const ROUTES = {
  main: '/main',
  archive: '/archive',
  diaries: '/diaries',
  timeCapsules: '/time-capsules',
  interviews: '/interviews',
  interviewEdit: '/interviews/edit',
  profile: '/profile',
} as const;

interface UserProfile {
  user_id: number;
  account_id: string;
  username: string;
}

interface InterviewSummary {
  interview_id: number;
  user_id?: number;
  chapter_name: string;
  created_at?: string;
}

interface InterviewQuestionItem {
  question_id: number;
  interview_id: number;
  question_answer: string;
}

interface ChapterDraft {
  chapterIndex: number;
  chapterCode: string;
  era: '10대~20대' | '30대~40대' | '50대~60대' | '70대~80대';
  defaultLabel: string;
  interview_id: number | null;
  title: string;
  content: string;
  isCompleted: boolean;
  lastSavedText: string;
}

interface AutobiographyEditPageProps {
  onLogout?: () => void;
  onNavigate?: (path: string) => void;
}

const CHAPTER_PRESETS: Array<{
  chapterCode: string;
  era: '10대~20대' | '30대~40대' | '50대~60대' | '70대~80대';
  defaultLabel: string;
}> = [
  { chapterCode: 'CHAPTER 01', era: '10대~20대', defaultLabel: '나의 어린 시절' },
  { chapterCode: 'CHAPTER 02', era: '30대~40대', defaultLabel: '첫 직장의 기억' },
  { chapterCode: 'CHAPTER 03', era: '50대~60대', defaultLabel: '함께라는 이름' },
  { chapterCode: 'CHAPTER 04', era: '70대~80대', defaultLabel: '오늘의 나에게' },
];

export default function AutobiographyEditPage({
  onLogout,
  onNavigate,
}: AutobiographyEditPageProps) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [chapters, setChapters] = useState<ChapterDraft[]>(() =>
    CHAPTER_PRESETS.map((preset, idx) => ({
      chapterIndex: idx,
      chapterCode: preset.chapterCode,
      era: preset.era,
      defaultLabel: preset.defaultLabel,
      interview_id: null,
      title: preset.defaultLabel,
      content: '',
      isCompleted: false,
      lastSavedText: '',
    }))
  );

  const [selectedChapterIndex, setSelectedChapterIndex] = useState<number>(() => {
    const params = new URLSearchParams(window.location.search);
    const chapParam = Number(params.get('chapter'));
    if (!Number.isNaN(chapParam) && chapParam >= 0 && chapParam < 4) {
      return chapParam;
    }
    return 0;
  });

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [fetchError, setFetchError] = useState<string>('');

  // 에디터 서식 상태
  const [fontFamily, setFontFamily] = useState<'serif' | 'sans'>('serif');
  const [fontSize, setFontSize] = useState<'14px' | '16px' | '18px'>('16px');
  const [isBold, setIsBold] = useState<boolean>(false);
  const [textAlign, setTextAlign] = useState<'left' | 'center' | 'right'>('left');

  // 텍스트 선택 및 AI 문체 다듬기 상태
  const [selectedRange, setSelectedRange] = useState<{ start: number; end: number; text: string } | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const displayName = user?.username || user?.account_id || 'FIN';
  const currentChapter = chapters[selectedChapterIndex] || chapters[0];

  const completedCount = useMemo(
    () => chapters.filter((c) => c.isCompleted || c.content.trim().length > 0).length,
    [chapters]
  );

  // 상세 대화 내역 로드
  const loadChapterDetail = async (
    interviewId: number,
    chapterIdx: number,
    fallbackTitle: string,
    token: string
  ) => {
    try {
      const res = await fetch(`${API_BASE_URL}/interviews/${interviewId}`, {
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
      });
      if (!res.ok) return;
      const result = await res.json();
      if (result.success && result.data) {
        const questions: InterviewQuestionItem[] = Array.isArray(result.data.questions)
          ? result.data.questions
          : [];
        const rawTitle: string = result.data.chapter_name || fallbackTitle;
        const cleanedTitle = rawTitle.replace(/^\[[^\]]+\]\s*/, '').trim() || fallbackTitle;

        const mergedContent =
          result.data.autobiography_text ||
          questions
            .map((q) => {
              const text = String(q.question_answer || '');
              const answerOnly = text
                .split('\n')
                .filter((line) => !line.startsWith('Q:'))
                .join('\n')
                .replace(/^A:\s*/, '')
                .trim();
              return answerOnly || text;
            })
            .filter(Boolean)
            .join('\n\n');

        setChapters((prev) =>
          prev.map((item, idx) =>
            idx === chapterIdx
              ? {
                  ...item,
                  interview_id: interviewId,
                  title: cleanedTitle,
                  content: mergedContent,
                  isCompleted: questions.length > 0 || mergedContent.trim().length > 0,
                  lastSavedText: '불러옴',
                }
              : item
          )
        );
      }
    } catch {
      // 개별 조회 실패 시 기본값 유지
    }
  };

  // 초기 사용자 및 단원 목록 로드
  useEffect(() => {
    const savedUser = localStorage.getItem('user');
    if (savedUser) {
      try {
        setUser(JSON.parse(savedUser));
      } catch {
        // ignore
      }
    }

    const token = localStorage.getItem('accessToken');
    if (!token) {
      setIsLoading(false);
      if (onLogout) onLogout();
      return;
    }

    const fetchAll = async () => {
      setIsLoading(true);
      setFetchError('');
      try {
        const res = await fetch(`${API_BASE_URL}/interviews`, {
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
        });

        if (res.status === 401) {
          localStorage.removeItem('accessToken');
          localStorage.removeItem('user');
          if (onLogout) onLogout();
          return;
        }

        const result = await res.json();
        if (!res.ok || !result.success) {
          setFetchError(result?.error?.message || '자서전 단원 목록을 불러오지 못했습니다.');
          return;
        }

        const list: InterviewSummary[] = Array.isArray(result.data) ? result.data : [];

        const initialMapped = CHAPTER_PRESETS.map((preset, idx) => {
          const eraPrefix = preset.era.slice(0, 3); // '10대', '30대', '50대', '70대'
          const matched =
            list.find(
              (item) =>
                item.chapter_name?.includes(preset.era) ||
                item.chapter_name?.includes(eraPrefix)
            ) ||
            list[idx] ||
            null;

          const cleanedTitle = matched?.chapter_name
            ? matched.chapter_name.replace(/^\[[^\]]+\]\s*/, '').trim()
            : preset.defaultLabel;

          return {
            chapterIndex: idx,
            chapterCode: preset.chapterCode,
            era: preset.era,
            defaultLabel: preset.defaultLabel,
            interview_id: matched ? matched.interview_id : null,
            title: cleanedTitle,
            content: '',
            isCompleted: Boolean(matched),
            lastSavedText: matched ? '저장됨' : '',
          };
        });

        setChapters(initialMapped);

        await Promise.all(
          initialMapped.map((chap, idx) =>
            chap.interview_id
              ? loadChapterDetail(chap.interview_id, idx, chap.title, token)
              : Promise.resolve()
          )
        );
      } catch {
        setFetchError('서버(http://3.26.210.69:4000)에 연결할 수 없습니다.');
      } finally {
        setIsLoading(false);
      }
    };

    fetchAll();
  }, [onLogout]);

  // 현재 장의 제목/본문 변경 핸들러
  const updateCurrentChapter = (patch: Partial<ChapterDraft>) => {
    setChapters((prev) =>
      prev.map((item, idx) =>
        idx === selectedChapterIndex ? { ...item, ...patch } : item
      )
    );
  };

  // 본문 드래그 선택 감지 (AI 문체 변경 툴바 연동)
  const handleSelectText = () => {
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    if (end > start) {
      setSelectedRange({
        start,
        end,
        text: currentChapter.content.slice(start, end),
      });
    } else {
      setSelectedRange(null);
    }
  };

  // AI 문체 변경 / 문장 다듬기 적용
  const handleApplyAiStyle = (mode: 'warm' | 'formal' | 'polish') => {
    const targetText = selectedRange?.text || currentChapter.content;
    if (!targetText.trim()) {
      alert('다듬을 문장을 먼저 입력하거나 드래그해 선택해 주세요.');
      return;
    }

    let transformed = targetText.trim();
    if (mode === 'warm') {
      transformed = transformed
        .replace(/했다\./g, '했던 따뜻한 기억이 난다.')
        .replace(/이었다\./g, '이었던 소중한 순간이었다.');
      if (transformed === targetText.trim()) {
        transformed = `${transformed} 그날의 온기는 지금도 마음속에 잔잔히 남아 있다.`;
      }
    } else if (mode === 'formal') {
      transformed = transformed
        .replace(/했다\./g, '하였습니다.')
        .replace(/이었다\./g, '이었습니다.')
        .replace(/한다\./g, '합니다.')
        .replace(/있다\./g, '있습니다.');
    } else {
      transformed = transformed
        .replace(/\s{2,}/g, ' ')
        .replace(/\n{3,}/g, '\n\n');
    }

    if (selectedRange) {
      const updated =
        currentChapter.content.slice(0, selectedRange.start) +
        transformed +
        currentChapter.content.slice(selectedRange.end);
      updateCurrentChapter({ content: updated });
      setSelectedRange(null);
    } else {
      updateCurrentChapter({ content: transformed });
    }
  };

  // '최종 확정하기' 클릭 시 백엔드 저장 (POST /api/interviews/message)
  const handleFinalizeSave = async () => {
    if (!currentChapter.title.trim()) {
      alert('장 제목을 입력해 주세요.');
      return;
    }
    if (!currentChapter.content.trim()) {
      alert('저장할 자서전 본문 내용을 입력해 주세요.');
      return;
    }

    const token = localStorage.getItem('accessToken');
    if (!token) {
      if (onLogout) onLogout();
      return;
    }

    setIsSaving(true);
    try {
      const chapterNameWithEra = currentChapter.title.includes(currentChapter.era)
        ? currentChapter.title.trim()
        : `[${currentChapter.era}] ${currentChapter.title.trim()}`;

      const response = await fetch(`${API_BASE_URL}/interviews/message`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          interview_id: currentChapter.interview_id,
          chapter_name: chapterNameWithEra.slice(0, 100),
          user_answer: currentChapter.content.trim(),
        }),
      });

      if (response.status === 401) {
        localStorage.removeItem('accessToken');
        localStorage.removeItem('user');
        if (onLogout) onLogout();
        return;
      }

      const result = await response.json();
      if (!response.ok || !result.success) {
        alert(result?.error?.message || '자서전 저장 중 오류가 발생했습니다.');
        return;
      }

      const savedId: number | null =
        result.data?.interview_id ?? currentChapter.interview_id;
      const nowTime = new Date().toLocaleTimeString('ko-KR', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      });

      updateCurrentChapter({
        interview_id: savedId,
        isCompleted: true,
        lastSavedText: `최종 확정 ${nowTime}`,
      });

      alert(`${selectedChapterIndex + 1}장 자서전이 최종 확정되어 저장되었습니다.`);
      if (onNavigate) {
        onNavigate(ROUTES.interviews);
      }
    } catch {
      alert('서버(http://3.26.210.69:4000)에 연결할 수 없어 저장하지 못했습니다.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleNavigateRoute = (path: string) => {
    window.history.pushState({}, '', path);
    if (onNavigate) {
      onNavigate(path);
    }
  };

  return (
    <div className="min-h-screen w-full bg-[#FAF7F2] text-[#2C221A] flex flex-col font-['Noto_Sans_KR',sans-serif]">
      {/* 1. 상단 공통 헤더 (AutobiographyPage와 동일 스타일 및 기능) */}
      <header className="sticky top-0 z-30 w-full bg-[#FAF6F0]/95 backdrop-blur-sm border-b border-[#E8E1D9]">
        <div className="max-w-[1200px] mx-auto px-5 sm:px-8 h-16 flex items-center justify-between">
          {/* 왼쪽 로고 */}
          <button
            type="button"
            onClick={() => handleNavigateRoute(ROUTES.main)}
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

          {/* 중앙 네비게이션 메뉴 ('자서전' 활성화) */}
          <nav className="hidden md:flex items-center gap-8 text-[13px] font-medium">
            <button
              type="button"
              onClick={() => handleNavigateRoute(ROUTES.archive)}
              className="flex items-center gap-1.5 text-[#7D6E60] hover:text-[#2C221A] transition-colors py-5 cursor-pointer"
            >
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <rect x="3" y="3" width="18" height="18" rx="2" />
                <line x1="3" y1="9" x2="21" y2="9" />
              </svg>
              아카이브
            </button>

            <button
              type="button"
              onClick={() => handleNavigateRoute(ROUTES.diaries)}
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
              onClick={() => handleNavigateRoute(ROUTES.timeCapsules)}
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
              onClick={() => handleNavigateRoute(ROUTES.interviews)}
              className="flex items-center gap-1.5 text-[#2C221A] font-semibold border-b-2 border-[#9B7348] py-5 cursor-pointer"
            >
              <svg className="w-3.5 h-3.5 text-[#9B7348]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
                <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
              </svg>
              자서전
            </button>
          </nav>

          {/* 오른쪽 사용자 프로필 및 로그아웃 */}
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => handleNavigateRoute(ROUTES.profile)}
              className="flex items-center gap-2 pl-2 pr-3 py-1.5 rounded-full bg-[#F2ECE3] hover:bg-[#E8DFD2] border border-[#E8E1D9] transition-colors cursor-pointer"
            >
              <span className="w-6 h-6 rounded-full bg-[#9B7348] text-white text-[11px] font-bold flex items-center justify-center">
                {displayName.slice(0, 1).toUpperCase()}
              </span>
              <div className="text-left">
                <span className="block text-xs font-semibold text-[#3E2D1E] leading-tight">
                  {displayName} 님
                </span>
                <span className="block text-[10px] text-[#8C7A68] leading-tight">
                  오늘도 기록해볼까요?
                </span>
              </div>
              <span className="text-xs text-[#8C7A68] ml-0.5">›</span>
            </button>

            {onLogout && (
              <button
                type="button"
                onClick={onLogout}
                className="text-[11px] text-[#8C7A68] hover:text-[#2C221A] px-2 py-1 cursor-pointer"
              >
                로그아웃
              </button>
            )}
          </div>
        </div>
      </header>

      {/* 2. 좌우 2단 분할 본문 */}
      <div className="flex-1 w-full max-w-[1200px] mx-auto grid grid-cols-1 lg:grid-cols-[270px_1fr]">
        {/* 왼쪽 사이드바: 나의 이야기 (1장, 2장, 3장, 4장 클릭 이동) */}
        <aside className="px-6 py-9 lg:border-r border-[#EAE2D6] bg-[#FAF7F2] flex flex-col justify-between">
          <div>
            <h1 className="font-['Noto_Serif_KR',serif] text-2xl font-bold text-[#2C221A] mb-2">
              나의 이야기
            </h1>
            <p className="text-xs text-[#8C7A68] leading-relaxed mb-6">
              삶의 장면들을 천천히 읽고,
              <br />
              나의 말로 다듬어 보세요.
            </p>

            {/* 검토 완료 진행 바 */}
            <div className="mb-6">
              <div className="flex items-center justify-between text-[11px] mb-1.5">
                <span className="text-[#7D6E60] font-medium">검토 완료</span>
                <span className="text-[#9B7348] font-bold">{completedCount} / 4장</span>
              </div>
              <div className="w-full h-1.5 rounded-full bg-[#EAE1D4] overflow-hidden">
                <div
                  className="h-full bg-[#9B7348] rounded-full transition-all duration-300"
                  style={{ width: `${(completedCount / 4) * 100}%` }}
                />
              </div>
            </div>

            {/* 1장 ~ 4장 네비게이션 버튼 */}
            <nav aria-label="자서전 장 목차" className="space-y-2.5">
              {chapters.map((chapter, idx) => {
                const isSelected = idx === selectedChapterIndex;
                const statusLabel = isSelected
                  ? '검토 중 · 현재 편집 중'
                  : chapter.isCompleted
                  ? '✓ 검토 완료'
                  : '○ 검토 전';

                return (
                  <button
                    key={chapter.chapterCode}
                    type="button"
                    onClick={() => {
                      setSelectedChapterIndex(idx);
                      setSelectedRange(null);
                    }}
                    className={`w-full text-left px-4 py-3.5 rounded-xl border transition-all flex items-center justify-between cursor-pointer ${
                      isSelected
                        ? 'bg-[#EFE6D8] border-[#9B7348] shadow-2xs'
                        : 'bg-[#FAF7F2] hover:bg-[#F3ECE1] border-[#E6DDD0]'
                    }`}
                  >
                    <div className="min-w-0 pr-2">
                      <p className="text-xs font-bold text-[#2C221A] truncate">
                        {idx + 1}장. {chapter.title}
                      </p>
                      <p
                        className={`text-[11px] mt-1 flex items-center gap-1 ${
                          isSelected
                            ? 'text-[#9B7348] font-semibold'
                            : chapter.isCompleted
                            ? 'text-[#6D8B5E]'
                            : 'text-[#9E8E7E]'
                        }`}
                      >
                        {isSelected && (
                          <span className="w-1.5 h-1.5 rounded-full bg-[#9B7348] inline-block" />
                        )}
                        {statusLabel}
                      </p>
                    </div>
                    <span className="text-sm text-[#8C7A68] shrink-0">›</span>
                  </button>
                );
              })}
            </nav>

            {/* 나의 목소리를 담아보세요 안내 박스 */}
            <div className="mt-7 pt-5 border-t border-[#EAE2D6]">
              <p className="text-xs font-bold text-[#9B7348] mb-1">
                ✦ 나의 목소리를 담아보세요
              </p>
              <p className="text-[11px] text-[#8C7A68] leading-relaxed">
                문장을 선택하면 AI의 도움으로 표현을 바꿀 수 있어요.
              </p>
            </div>
          </div>

          <div className="mt-8 pt-4 border-t border-[#EAE2D6] text-[11px] text-[#9E8E7E] flex items-center gap-1.5">
            <span>🔒</span>
            <span>오직 나만 볼 수 있는 원고</span>
          </div>
        </aside>

        {/* 오른쪽 자서전 검토 및 수정 에디터 영역 */}
        <main className="px-6 sm:px-11 py-8 sm:py-10 flex flex-col justify-between bg-[#FAF7F2]">
          <div>
            {fetchError && (
              <div className="mb-5 p-3.5 rounded-2xl bg-[#FCEEEA] border border-[#F3D1C8] text-xs text-[#A84A3A] font-medium">
                {fetchError}
              </div>
            )}

            {/* 상단 라벨 & '최종 확정하기' 버튼 ('임시 저장' 삭제됨) */}
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 mb-6">
              <div>
                <p className="text-xs text-[#8C7A68] flex items-center gap-1.5 mb-2">
                  <span>📖</span>
                  <span>AI 자서전 · 검토 및 편집</span>
                </p>
                <h2 className="font-['Noto_Serif_KR',serif] text-2xl sm:text-[28px] font-bold text-[#2C221A] mb-1.5">
                  AI가 작성한 자서전 검토 및 수정
                </h2>
                <p className="text-xs text-[#8C7A68]">
                  AI가 인터뷰를 바탕으로 정리한 이야기입니다. 내용이나 표현을 자유롭게 수정해 보세요.
                </p>
              </div>

              <div className="flex items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={handleFinalizeSave}
                  disabled={isSaving}
                  className="h-10 px-5 rounded-xl bg-[#9B7348] hover:bg-[#87623B] disabled:opacity-60 text-white text-xs font-semibold flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                >
                  <span>✓</span>
                  <span>{isSaving ? '저장 중...' : '최종 확정하기'}</span>
                </button>
              </div>
            </div>

            {isLoading ? (
              <div className="w-full py-28 text-center text-xs text-[#8C7A68]">
                작성된 자서전을 불러오는 중입니다...
              </div>
            ) : (
              /* 에디터 카드 박스 */
              <div className="rounded-2xl bg-[#FCF9F4] border border-[#E6DDD0] p-6 sm:p-8 shadow-2xs">
                {/* 챕터 번호 / 상태 배지 / 저장 상태 */}
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-bold tracking-wider text-[#9B7348] uppercase">
                      {currentChapter.chapterCode}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-[#EFE6D8] text-[#9B7348] text-[10px] font-semibold">
                      검토 중
                    </span>
                  </div>
                  {currentChapter.lastSavedText && (
                    <span className="text-[11px] text-[#9E8E7E]">
                      {currentChapter.lastSavedText}
                    </span>
                  )}
                </div>

                {/* 장 제목 입력칸 */}
                <div className="mb-5">
                  <label className="block text-[11px] font-medium text-[#8C7A68] mb-1.5">
                    장 제목
                  </label>
                  <div className="relative flex items-center">
                    <input
                      type="text"
                      maxLength={100}
                      value={currentChapter.title}
                      onChange={(e) => updateCurrentChapter({ title: e.target.value })}
                      placeholder="장 제목을 입력하세요"
                      className="w-full h-12 px-4 pr-10 rounded-xl bg-[#FAF6EF] border border-[#E4DACB] font-['Noto_Serif_KR',serif] text-lg font-bold text-[#2C221A] focus:outline-none focus:border-[#9B7348]"
                    />
                    <span className="absolute right-3.5 text-sm text-[#9E8E7E] pointer-events-none">
                      ✎
                    </span>
                  </div>
                </div>

                {/* 텍스트 서식 툴바 */}
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-4 border-b border-[#EAE1D4]">
                  <div className="flex items-center gap-2">
                    <select
                      value={fontFamily}
                      onChange={(e) => setFontFamily(e.target.value as 'serif' | 'sans')}
                      className="h-8 px-2.5 rounded-lg bg-[#FAF6EF] border border-[#E4DACB] text-xs text-[#3E2D1E] focus:outline-none"
                    >
                      <option value="serif">Noto Serif KR</option>
                      <option value="sans">Noto Sans KR</option>
                    </select>

                    <select
                      value={fontSize}
                      onChange={(e) => setFontSize(e.target.value as '14px' | '16px' | '18px')}
                      className="h-8 px-2 rounded-lg bg-[#FAF6EF] border border-[#E4DACB] text-xs text-[#3E2D1E] focus:outline-none"
                    >
                      <option value="14px">14</option>
                      <option value="16px">16</option>
                      <option value="18px">18</option>
                    </select>

                    <span className="h-4 w-[1px] bg-[#E4DACB] mx-1" />

                    <button
                      type="button"
                      onClick={() => setIsBold((prev) => !prev)}
                      className={`w-7 h-7 rounded-md text-xs font-bold flex items-center justify-center cursor-pointer ${
                        isBold ? 'bg-[#EFE6D8] text-[#2C221A]' : 'text-[#6E5D4F] hover:bg-[#F3ECE1]'
                      }`}
                      title="굵게"
                    >
                      B
                    </button>

                    <button
                      type="button"
                      onClick={() => setTextAlign('left')}
                      className={`w-7 h-7 rounded-md text-xs flex items-center justify-center cursor-pointer ${
                        textAlign === 'left' ? 'bg-[#EFE6D8] text-[#2C221A]' : 'text-[#6E5D4F]'
                      }`}
                      title="왼쪽 정렬"
                    >
                      ≡
                    </button>
                    <button
                      type="button"
                      onClick={() => setTextAlign('center')}
                      className={`w-7 h-7 rounded-md text-xs flex items-center justify-center cursor-pointer ${
                        textAlign === 'center' ? 'bg-[#EFE6D8] text-[#2C221A]' : 'text-[#6E5D4F]'
                      }`}
                      title="가운데 정렬"
                    >
                      ≣
                    </button>
                  </div>

                  {/* AI 문체 변경 툴바 */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-semibold text-[#9B7348] mr-1">
                      ✦ AI 문체 변경
                    </span>
                    <button
                      type="button"
                      onClick={() => handleApplyAiStyle('warm')}
                      className="px-2.5 py-1 rounded-lg bg-[#FAF6EF] hover:bg-[#EFE6D8] border border-[#E4DACB] text-[11px] text-[#3E2D1E] cursor-pointer"
                    >
                      더 따뜻하게
                    </button>
                    <button
                      type="button"
                      onClick={() => handleApplyAiStyle('formal')}
                      className="px-2.5 py-1 rounded-lg bg-[#FAF6EF] hover:bg-[#EFE6D8] border border-[#E4DACB] text-[11px] text-[#3E2D1E] cursor-pointer"
                    >
                      더 격식있게
                    </button>
                    <button
                      type="button"
                      onClick={() => handleApplyAiStyle('polish')}
                      className="px-2.5 py-1 rounded-lg bg-[#EFE6D8] hover:bg-[#E5D8C5] text-[11px] font-semibold text-[#9B7348] cursor-pointer"
                    >
                      ✎ 문장 다듬기
                    </button>
                  </div>
                </div>

                {/* 작성된 자서전 본문 편집 영역 */}
                <textarea
                  ref={textareaRef}
                  rows={14}
                  value={currentChapter.content}
                  onSelect={handleSelectText}
                  onChange={(e) => updateCurrentChapter({ content: e.target.value })}
                  placeholder={`${selectedChapterIndex + 1}장 (${currentChapter.era})의 자서전 이야기를 자유롭게 작성하거나 수정해 보세요.`}
                  style={{
                    fontFamily:
                      fontFamily === 'serif'
                        ? "'Noto Serif KR', Georgia, serif"
                        : "'Noto Sans KR', sans-serif",
                    fontSize,
                    fontWeight: isBold ? 700 : 400,
                    textAlign,
                  }}
                  className="w-full bg-transparent text-[#2C221A] leading-8 resize-y focus:outline-none"
                />

                <div className="mt-4 pt-3 border-t border-[#EAE1D4] flex items-center justify-between text-[11px] text-[#9E8E7E]">
                  <span>직접 수정하거나 문장을 선택해 다듬을 수 있어요</span>
                  <span>{currentChapter.content.length}자</span>
                </div>
              </div>
            )}
          </div>

          {/* 하단 이전 장 / 다음 장 이동 바 */}
          <div className="mt-7 flex items-center justify-between">
            <button
              type="button"
              onClick={() => {
                setSelectedChapterIndex((prev) => Math.max(0, prev - 1));
                setSelectedRange(null);
              }}
              disabled={selectedChapterIndex === 0}
              className="h-10 px-4 rounded-xl bg-[#FCF9F4] hover:bg-[#EFE6D8] disabled:opacity-40 border border-[#E4DACB] text-xs font-semibold text-[#3E2D1E] flex items-center gap-1.5 transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              <span>‹</span>
              <span>이전 장으로</span>
            </button>

            <span className="text-xs font-medium text-[#8C7A68]">
              {selectedChapterIndex + 1}장 / 전체 4장
            </span>

            <button
              type="button"
              onClick={() => {
                setSelectedChapterIndex((prev) => Math.min(3, prev + 1));
                setSelectedRange(null);
              }}
              disabled={selectedChapterIndex === 3}
              className="h-10 px-4 rounded-xl bg-[#FCF9F4] hover:bg-[#EFE6D8] disabled:opacity-40 border border-[#E4DACB] text-xs font-semibold text-[#3E2D1E] flex items-center gap-1.5 transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              <span>다음 장으로</span>
              <span>›</span>
            </button>
          </div>
        </main>
      </div>
    </div>
  );
}