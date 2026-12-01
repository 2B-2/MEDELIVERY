import React, { useEffect, useRef, useState } from 'react';

const API_BASE_URL = 'http://medelivery.duckdns.org/api';

interface AutobiographyInterviewPageProps {
  onLogout: () => void;
  onNavigate: (path: string) => void;
}

interface AgeStage {
  id: string;
  label: string;
  subtitle: string;
  chapterName: string;
  defaultQuestion: string;
  icon: 'sprout' | 'laptop' | 'heart' | 'briefcase';
}

interface ChatMessage {
  id: string;
  sender: 'ai' | 'user';
  type: 'text' | 'voice';
  text: string;
  audioUrl?: string;
  durationSec?: number;
}

interface InterviewChapter {
  interview_id: number;
  chapter_name: string;
  created_at: string;
}

const AGE_STAGES: AgeStage[] = [
  {
    id: '10-20',
    label: '10~20대',
    subtitle: '어린 시절과 꿈',
    chapterName: '10~20대 · 어린 시절과 꿈',
    defaultQuestion: "10대에 처음으로 '내가 성장하고 있다'고 느낀 순간은 언제였나요?",
    icon: 'sprout',
  },
  {
    id: '30-40',
    label: '30~40대',
    subtitle: '새로운 시작과 도전',
    chapterName: '30~40대 · 새로운 시작과 도전',
    defaultQuestion: '30~40대 시절, 가장 용기 있게 내디뎠던 새로운 도전은 무엇이었나요?',
    icon: 'laptop',
  },
  {
    id: '50-60',
    label: '50~60대',
    subtitle: '사랑과 관계',
    chapterName: '50~60대 · 사랑과 관계',
    defaultQuestion: '지금까지 살아오면서 가장 고마웠던 사람과 그 이유를 들려주시겠어요?',
    icon: 'heart',
  },
  {
    id: '70-80',
    label: '70~80대',
    subtitle: '일과 삶의 전환점',
    chapterName: '70~80대 · 일과 삶의 전환점',
    defaultQuestion: '지나온 삶에서 가장 큰 전환점이 되었던 순간과 후손에게 전하고 싶은 한마디는 무엇인가요?',
    icon: 'briefcase',
  },
];

function formatSeconds(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export default function AutobiographyInterviewPage({
  onLogout,
  onNavigate,
}: AutobiographyInterviewPageProps) {
  const [userName, setUserName] = useState<string>('FIN');
  const [selectedStageId, setSelectedStageId] = useState<string>('10-20');

  // 나이대별 백엔드 interview_id, 대화 메시지, 생성된 자서전 본문 관리
  const [chapterIds, setChapterIds] = useState<Record<string, number>>({});
  const [messagesByStage, setMessagesByStage] = useState<Record<string, ChatMessage[]>>(() => {
    const initial: Record<string, ChatMessage[]> = {};
    AGE_STAGES.forEach((stage) => {
      initial[stage.id] = [
        {
          id: `init-${stage.id}`,
          sender: 'ai',
          type: 'text',
          text: stage.defaultQuestion,
        },
      ];
    });
    return initial;
  });
  const [autobiographyByStage, setAutobiographyByStage] = useState<Record<string, string>>({});

  // 입력창 & 전송 상태
  const [inputText, setInputText] = useState<string>('');
  const [isSending, setIsSending] = useState<boolean>(false);

  // 음성 녹음 & 재생 상태
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [recordingSeconds, setRecordingSeconds] = useState<number>(0);
  const [voiceTranscript, setVoiceTranscript] = useState<string>('');
  const [playingMsgId, setPlayingMsgId] = useState<string | null>(null);

  // 자서전 생성 결과 모달
  const [isBookModalOpen, setIsBookModalOpen] = useState<boolean>(false);
  const [isGeneratingBook, setIsGeneratingBook] = useState<boolean>(false);

  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const speechRecRef = useRef<any>(null);
  const recordTimerRef = useRef<number | null>(null);
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);

  const currentStage = AGE_STAGES.find((s) => s.id === selectedStageId) || AGE_STAGES[0];
  const currentMessages = messagesByStage[selectedStageId] || [];

  // 전체 기록한 이야기 개수 계산
  const totalRecordedCount = Object.values(messagesByStage).reduce(
    (sum, msgs) => sum + msgs.filter((m) => m.sender === 'user').length,
    0
  );

  // 사용자 정보 로드
  useEffect(() => {
    const savedUserRaw = localStorage.getItem('user');
    if (savedUserRaw) {
      try {
        const parsed = JSON.parse(savedUserRaw);
        if (parsed.username || parsed.name) {
          setUserName(parsed.username || parsed.name);
        }
      } catch {
        // ignore parse error
      }
    }

    const token = localStorage.getItem('accessToken');
    if (!token) return;

    fetch(`${API_BASE_URL}/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (json?.data?.username) {
          setUserName(json.data.username);
        }
      })
      .catch(() => {});
  }, []);

  // 기존 저장된 자서전 단원 및 문답 내역 불러오기
  useEffect(() => {
    const token = localStorage.getItem('accessToken');
    if (!token) return;

    const loadAllChapters = async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/interviews`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) return;
        const json = await res.json();
        const interviews: InterviewChapter[] = Array.isArray(json.data) ? json.data : [];

        const mappedIds: Record<string, number> = {};
        for (const stage of AGE_STAGES) {
          const found = interviews.find(
            (iv) => iv.chapter_name === stage.chapterName || iv.chapter_name.startsWith(stage.label)
          );
          if (found) {
            mappedIds[stage.id] = found.interview_id;
            const qRes = await fetch(`${API_BASE_URL}/interviews/${found.interview_id}/questions`, {
              headers: { Authorization: `Bearer ${token}` },
            });
            if (qRes.ok) {
              const qJson = await qRes.json();
              const questions = qJson.data?.questions || [];
              const story = qJson.data?.autobiography_text || '';
              const nextQ = qJson.next_ai_question || stage.defaultQuestion;

              if (story) {
                setAutobiographyByStage((prev) => ({ ...prev, [stage.id]: story }));
              }

              if (questions.length > 0) {
                const rebuilt: ChatMessage[] = [];
                questions.forEach((q: { question_id: number; question_answer: string }) => {
                  const lines = String(q.question_answer).split('\n');
                  const qLine =
                    lines.find((l) => l.startsWith('Q:'))?.replace(/^Q:\s*/, '') ||
                    stage.defaultQuestion;
                  const aLine =
                    lines
                      .filter((l) => !l.startsWith('Q:'))
                      .join('\n')
                      .replace(/^A:\s*/, '') || q.question_answer;

                  rebuilt.push({
                    id: `q-${q.question_id}`,
                    sender: 'ai',
                    type: 'text',
                    text: qLine,
                  });
                  rebuilt.push({
                    id: `a-${q.question_id}`,
                    sender: 'user',
                    type: 'text',
                    text: aLine,
                  });
                });
                rebuilt.push({
                  id: `next-${found.interview_id}-${questions.length}`,
                  sender: 'ai',
                  type: 'text',
                  text: nextQ,
                });
                setMessagesByStage((prev) => ({ ...prev, [stage.id]: rebuilt }));
              }
            }
          }
        }
        setChapterIds(mappedIds);
      } catch {
        // 네트워크 일시 오류 시 기본 질문 유지
      }
    };

    loadAllChapters();
  }, []);

  // 새 메시지 추가 시 스크롤 하단 이동
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [currentMessages, selectedStageId]);

  // 해당 나이대의 interview_id 확보 (없으면 자동 생성)
  const ensureChapterId = async (stage: AgeStage, token: string): Promise<number | null> => {
    if (chapterIds[stage.id]) return chapterIds[stage.id];

    const res = await fetch(`${API_BASE_URL}/interviews`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ chapter_name: stage.chapterName }),
    });
    if (!res.ok) return null;
    const json = await res.json();
    const newId = json.data?.interview_id;
    if (newId) {
      setChapterIds((prev) => ({ ...prev, [stage.id]: newId }));
      return newId;
    }
    return null;
  };

  // 답변 전송 (텍스트 또는 음성 변환 텍스트)
  const handleSendAnswer = async (options?: {
    type?: 'text' | 'voice';
    textOverride?: string;
    audioUrl?: string;
    durationSec?: number;
  }) => {
    const msgType = options?.type || 'text';
    const answerText = (options?.textOverride ?? inputText).trim();
    if (!answerText || isSending) return;

    const stage = currentStage;
    const lastAiMsg = [...currentMessages].reverse().find((m) => m.sender === 'ai');
    const questionText = lastAiMsg ? lastAiMsg.text : stage.defaultQuestion;

    const userMsgId = `user-${Date.now()}`;
    const newUserMsg: ChatMessage = {
      id: userMsgId,
      sender: 'user',
      type: msgType,
      text: answerText,
      audioUrl: options?.audioUrl,
      durationSec: options?.durationSec,
    };

    setMessagesByStage((prev) => ({
      ...prev,
      [stage.id]: [...(prev[stage.id] || []), newUserMsg],
    }));
    if (msgType === 'text') setInputText('');
    setIsSending(true);

    try {
      const token = localStorage.getItem('accessToken');
      if (!token) {
        onNavigate('/login');
        return;
      }

      const interviewId = await ensureChapterId(stage, token);
      if (interviewId) {
        const res = await fetch(`${API_BASE_URL}/interviews/${interviewId}/questions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            question: questionText,
            answer: answerText,
          }),
        });

        if (res.ok) {
          const json = await res.json();
          const nextQuestion =
            json.next_ai_question ||
            `${stage.label} 시절의 소중한 이야기 감사합니다. 그때 가장 기억에 남는 감정은 무엇이었나요?`;

          if (json.autobiography_text) {
            setAutobiographyByStage((prev) => ({
              ...prev,
              [stage.id]: json.autobiography_text,
            }));
          }

          setMessagesByStage((prev) => ({
            ...prev,
            [stage.id]: [
              ...(prev[stage.id] || []),
              {
                id: `ai-${Date.now()}`,
                sender: 'ai',
                type: 'text',
                text: nextQuestion,
              },
            ],
          }));
        }
      }
    } catch {
      setMessagesByStage((prev) => ({
        ...prev,
        [stage.id]: [
          ...(prev[stage.id] || []),
          {
            id: `ai-fallback-${Date.now()}`,
            sender: 'ai',
            type: 'text',
            text: '소중한 이야기를 들려주셔서 감사합니다. 그 순간 함께했던 주변 사람들의 반응은 어땠나요?',
          },
        ],
      }));
    } finally {
      setIsSending(false);
    }
  };

  // 음성 녹음 시작 / 종료 토글
  const handleToggleVoiceRecord = async () => {
    if (isRecording) {
      if (recordTimerRef.current) {
        window.clearInterval(recordTimerRef.current);
        recordTimerRef.current = null;
      }
      if (speechRecRef.current) {
        try {
          speechRecRef.current.stop();
        } catch {
          // ignore
        }
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      setIsRecording(false);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mediaRecorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      let capturedTranscript = '';
      setVoiceTranscript('');
      setRecordingSeconds(0);

      const SpeechRecognition =
        (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      if (SpeechRecognition) {
        const recognition = new SpeechRecognition();
        recognition.lang = 'ko-KR';
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.onresult = (event: any) => {
          let combined = '';
          for (let i = 0; i < event.results.length; i++) {
            combined += event.results[i][0].transcript;
          }
          capturedTranscript = combined.trim();
          setVoiceTranscript(capturedTranscript);
        };
        recognition.start();
        speechRecRef.current = recognition;
      }

      const startTime = Date.now();
      recordTimerRef.current = window.setInterval(() => {
        setRecordingSeconds(Math.floor((Date.now() - startTime) / 1000));
      }, 1000);

      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };

      mediaRecorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        const duration = Math.max(1, Math.round((Date.now() - startTime) / 1000));
        const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        const audioUrl = URL.createObjectURL(audioBlob);

        const finalText =
          capturedTranscript ||
          inputText.trim() ||
          `[음성 녹음 답변 - ${formatSeconds(duration)}]`;

        setInputText('');
        setVoiceTranscript('');
        handleSendAnswer({
          type: 'voice',
          textOverride: finalText,
          audioUrl,
          durationSec: duration,
        });
      };

      mediaRecorderRef.current = mediaRecorder;
      mediaRecorder.start();
      setIsRecording(true);
    } catch {
      alert('마이크 접근 권한이 필요합니다. 브라우저 주소창에서 마이크 권한을 허용해 주세요.');
    }
  };

  // 음성 말풍선 재생/정지
  const handleTogglePlayAudio = (msg: ChatMessage) => {
    if (!msg.audioUrl) return;
    if (playingMsgId === msg.id && audioPlayerRef.current) {
      audioPlayerRef.current.pause();
      setPlayingMsgId(null);
      return;
    }

    if (audioPlayerRef.current) {
      audioPlayerRef.current.pause();
    }
    const audio = new Audio(msg.audioUrl);
    audioPlayerRef.current = audio;
    setPlayingMsgId(msg.id);
    audio.onended = () => setPlayingMsgId(null);
    audio.play().catch(() => setPlayingMsgId(null));
  };

  // 문답 종료 후 자서전 생성 버튼 클릭
  const handleGenerateAutobiography = async () => {
    setIsGeneratingBook(true);
    setIsBookModalOpen(true);

    const token = localStorage.getItem('accessToken');
    if (token) {
      try {
        for (const stage of AGE_STAGES) {
          const ivId = chapterIds[stage.id];
          if (!ivId) continue;
          const res = await fetch(`${API_BASE_URL}/interviews/${ivId}/questions`, {
            headers: { Authorization: `Bearer ${token}` },
          });
          if (res.ok) {
            const json = await res.json();
            if (json.data?.autobiography_text) {
              setAutobiographyByStage((prev) => ({
                ...prev,
                [stage.id]: json.data.autobiography_text,
              }));
            }
          }
        }
      } catch {
        // fallback to local conversation synthesis
      }
    }
    setIsGeneratingBook(false);
  };

  // 나이대별 아이콘 렌더러
  const renderStageIcon = (icon: AgeStage['icon'], active: boolean) => {
    const stroke = active ? '#FFFFFF' : '#8E6B47';
    if (icon === 'sprout') {
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth="2">
          <path d="M7 20h10" strokeLinecap="round" />
          <path d="M12 20v-8" strokeLinecap="round" />
          <path d="M12 12c0-4.5 3.5-7 7-7 0 4.5-2.5 7-7 7Z" />
          <path d="M12 14c0-3.5-2.8-5.5-5.5-5.5 0 3.5 2 5.5 5.5 5.5Z" />
        </svg>
      );
    }
    if (icon === 'laptop') {
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth="2">
          <rect x="4" y="5" width="16" height="11" rx="2" />
          <path d="M2 19h20" strokeLinecap="round" />
        </svg>
      );
    }
    if (icon === 'heart') {
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth="2">
          <path d="M12 20.5s-7-4.4-7-10.1A4.4 4.4 0 0 1 9.4 6c1.5 0 2.6.8 2.6 1.8C12 6.8 13.1 6 14.6 6A4.4 4.4 0 0 1 19 10.4c0 5.7-7 10.1-7 10.1Z" />
        </svg>
      );
    }
    return (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth="2">
        <rect x="3" y="7" width="18" height="13" rx="2" />
        <path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
      </svg>
    );
  };

  return (
    <div style={styles.pageWrapper}>
      {/* 공통 상단 헤더 */}
      <header style={styles.header}>
        <div style={styles.headerLeft}>
          <button
            type="button"
            onClick={() => onNavigate('/main')}
            style={styles.logoBtn}
          >
            <span style={styles.logoCircle}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#FFF" strokeWidth="2">
                <path d="M20.24 12.24a6 6 0 0 0-8.49-8.49L5 10.5V19h8.5z" />
                <line x1="16" y1="8" x2="2" y2="22" />
              </svg>
            </span>
            <span style={styles.logoText}>MEDELIVERY</span>
          </button>

          <nav style={styles.navMenu}>
            <button
              type="button"
              onClick={() => onNavigate('/main')}
              style={styles.navItem}
            >
              <span style={styles.navIcon}>▣</span> 아카이브
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/diaries')}
              style={styles.navItem}
            >
              <span style={styles.navIcon}>✎</span> 일기
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/time-capsules')}
              style={styles.navItem}
            >
              <span style={styles.navIcon}>⧖</span> 타임캡슐
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/interviews')}
              style={{ ...styles.navItem, ...styles.navItemActive }}
            >
              <span style={styles.navIcon}>📖</span> 자서전
              <span style={styles.activeUnderline} />
            </button>
          </nav>
        </div>

        <div style={styles.headerRight}>
          <button
            type="button"
            onClick={() => onNavigate('/profile')}
            style={styles.profileChip}
          >
            <span style={styles.profileAvatar}>{userName.slice(0, 1).toUpperCase()}</span>
            <div style={styles.profileTextBox}>
              <span style={styles.profileName}>{userName} 님</span>
              <span style={styles.profileSub}>오늘도 기록해볼까요?</span>
            </div>
            <span style={{ color: '#9E8C7A', fontSize: 13 }}>›</span>
          </button>
          <button type="button" onClick={onLogout} style={styles.logoutBtn}>
            로그아웃
          </button>
        </div>
      </header>

      {/* 메인 2단 레이아웃 */}
      <div style={styles.mainBody}>
        {/* 좌측 사이드바: 인생의 장면들 (나이대별 클릭 전환) */}
        <aside style={styles.sidebar}>
          <div>
            <h2 style={styles.sidebarTitle}>인생의 장면들</h2>
            <p style={styles.sidebarDesc}>
              시기별 질문을 선택해
              <br />
              이야기를 남겨보세요.
            </p>

            <div style={styles.stageList}>
              {AGE_STAGES.map((stage) => {
                const isSelected = stage.id === selectedStageId;
                return (
                  <button
                    key={stage.id}
                    type="button"
                    onClick={() => setSelectedStageId(stage.id)}
                    style={{
                      ...styles.stageCard,
                      ...(isSelected ? styles.stageCardActive : {}),
                    }}
                  >
                    <div style={styles.stageCardLeft}>
                      <span
                        style={{
                          ...styles.stageIconCircle,
                          ...(isSelected ? styles.stageIconCircleActive : {}),
                        }}
                      >
                        {renderStageIcon(stage.icon, isSelected)}
                      </span>
                      <div style={{ textAlign: 'left' }}>
                        <div style={styles.stageLabel}>{stage.label}</div>
                        <div style={styles.stageSubtitle}>{stage.subtitle}</div>
                      </div>
                    </div>
                    <span style={{ color: '#8E6B47', fontSize: 15 }}>›</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div style={styles.sidebarFooter}>
            <span style={styles.recordedLabel}>📄 기록한 이야기</span>
            <span style={styles.recordedCount}>{totalRecordedCount}개</span>
          </div>
        </aside>

        {/* 우측 AI 자서전 문답 채팅 영역 */}
        <main style={styles.chatSection}>
          <div style={styles.chatHeader}>
            <div style={styles.stageBadge}>
              {currentStage.label} · {currentStage.subtitle}
            </div>
            <h1 style={styles.mainHeading}>당신의 이야기를 들려주세요</h1>
            <p style={styles.subHeading}>AI가 질문하고, 당신의 목소리로 인생을 기록합니다.</p>
          </div>

          {/* 대화 말풍선 영역 */}
          <div style={styles.messagesContainer}>
            {currentMessages.map((msg) => {
              if (msg.sender === 'ai') {
                return (
                  <div key={msg.id} style={styles.aiRow}>
                    <div style={styles.aiAvatar}>
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#FFF" strokeWidth="2">
                        <path d="M20.24 12.24a6 6 0 0 0-8.49-8.49L5 10.5V19h8.5z" />
                        <line x1="16" y1="8" x2="2" y2="22" />
                      </svg>
                    </div>
                    <div style={styles.aiBubble}>{msg.text}</div>
                  </div>
                );
              }

              if (msg.type === 'voice') {
                const isPlaying = playingMsgId === msg.id;
                return (
                  <div key={msg.id} style={styles.voiceRow}>
                    <div style={styles.aiAvatar}>
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#FFF" strokeWidth="2">
                        <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
                        <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                      </svg>
                    </div>
                    <div style={styles.voiceBubble}>
                      <div style={styles.voiceTopLabel}>내 목소리로 남긴 답변</div>
                      <div style={styles.voicePlayerRow}>
                        <button
                          type="button"
                          onClick={() => handleTogglePlayAudio(msg)}
                          style={styles.playBtn}
                          title={isPlaying ? '일시정지' : '음성 재생'}
                        >
                          {isPlaying ? '❚❚' : '▶'}
                        </button>
                        <div style={styles.waveformBars}>
                          {[10, 18, 12, 22, 16, 24, 14, 20, 26, 15, 22, 18, 12, 24, 16, 20, 12, 18, 10, 14].map(
                            (h, idx) => (
                              <span
                                key={idx}
                                style={{
                                  ...styles.waveBar,
                                  height: `${h}px`,
                                  backgroundColor:
                                    isPlaying || idx < 11 ? '#9B7348' : '#D5C7B6',
                                }}
                              />
                            )
                          )}
                        </div>
                        <span style={styles.voiceDuration}>
                          {formatSeconds(msg.durationSec || 18)}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleTogglePlayAudio(msg)}
                          style={styles.replayBtn}
                          title="다시 듣기"
                        >
                          ↻
                        </button>
                      </div>
                      {msg.text && !msg.text.startsWith('[음성 녹음 답변') && (
                        <div style={styles.voiceTranscriptText}>“{msg.text}”</div>
                      )}
                    </div>
                  </div>
                );
              }

              return (
                <div key={msg.id} style={styles.userRow}>
                  <div style={styles.userBubble}>{msg.text}</div>
                  <div style={styles.userAvatar}>👤</div>
                </div>
              );
            })}
            <div ref={chatEndRef} />
          </div>

          {/* 하단 채팅 & 음성 답변 입력 카드 */}
          <div style={styles.inputCard}>
            <textarea
              value={isRecording ? voiceTranscript || '음성을 듣고 있습니다... 말씀해 주세요.' : inputText}
              onChange={(e) => setInputText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSendAnswer({ type: 'text' });
                }
              }}
              readOnly={isRecording}
              placeholder="이야기를 글로 적거나, 마이크를 눌러 들려주세요..."
              style={styles.textarea}
            />

            <div style={styles.inputToolbar}>
              <div style={styles.voiceActionGroup}>
                <button
                  type="button"
                  onClick={handleToggleVoiceRecord}
                  style={{
                    ...styles.voiceRecordBtn,
                    ...(isRecording ? styles.voiceRecordBtnActive : {}),
                  }}
                >
                  <span style={styles.micCircle}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#FFF" strokeWidth="2.2">
                      <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
                      <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                      <line x1="12" y1="19" x2="12" y2="23" />
                    </svg>
                  </span>
                  <span>
                    {isRecording
                      ? `녹음 완료 (${formatSeconds(recordingSeconds)})`
                      : '음성으로 답변'}
                  </span>
                </button>

                {inputText.trim() && !isRecording && (
                  <button
                    type="button"
                    onClick={() => setInputText('')}
                    style={styles.clearTextBtn}
                    title="입력 지우기"
                  >
                    지우기
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => handleSendAnswer({ type: 'text' })}
                disabled={isSending || isRecording || !inputText.trim()}
                style={{
                  ...styles.sendBtn,
                  opacity: isSending || isRecording || !inputText.trim() ? 0.5 : 1,
                }}
                title="답변 전송"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#FFF" strokeWidth="2.2">
                  <line x1="22" y1="2" x2="11" y2="13" />
                  <polygon points="22 2 15 22 11 13 2 9 22 2" />
                </svg>
              </button>
            </div>
          </div>

          {/* 우측 하단 '문답 종료 후 자서전 생성' 버튼 */}
          <div style={styles.bottomActionBar}>
            <button
              type="button"
              onClick={handleGenerateAutobiography}
              style={styles.generateBookBtn}
            >
              <span>📖</span>
              <span>문답 종료 후 자서전 생성</span>
            </button>
          </div>
        </main>
      </div>

      {/* 문답 종료 후 자서전 생성 결과 모달 */}
      {isBookModalOpen && (
        <div style={styles.modalBackdrop} onClick={() => setIsBookModalOpen(false)}>
          <div style={styles.modalBox} onClick={(e) => e.stopPropagation()}>
            <div style={styles.modalHeader}>
              <div>
                <h3 style={styles.modalTitle}>{userName}님의 인생 자서전</h3>
                <p style={styles.modalSub}>
                  나이대별 AI 인터뷰 문답을 바탕으로 엮은 1인칭 자서전 초안입니다.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsBookModalOpen(false)}
                style={styles.modalCloseBtn}
              >
                ✕
              </button>
            </div>

            <div style={styles.modalContent}>
              {isGeneratingBook ? (
                <p style={{ color: '#7D6E60', textAlign: 'center', padding: '32px 0' }}>
                  나누신 이야기를 한 편의 자서전으로 엮고 있습니다...
                </p>
              ) : (
                AGE_STAGES.map((stage) => {
                  const story = autobiographyByStage[stage.id];
                  const userReplies = (messagesByStage[stage.id] || []).filter(
                    (m) => m.sender === 'user'
                  );
                  if (!story && userReplies.length === 0) return null;

                  return (
                    <section key={stage.id} style={styles.chapterSection}>
                      <h4 style={styles.chapterTitle}>
                        {stage.label} · {stage.subtitle}
                      </h4>
                      <p style={styles.chapterBody}>
                        {story || userReplies.map((r) => r.text).join(' ')}
                      </p>
                    </section>
                  );
                })
              )}

              {!isGeneratingBook && totalRecordedCount === 0 && (
                <p style={{ color: '#7D6E60', textAlign: 'center', padding: '24px 0' }}>
                  아직 기록된 답변이 없습니다. 나이대를 선택해 최소 1개 이상의 이야기를 남겨주세요.
                </p>
              )}
            </div>

            <div style={styles.modalFooter}>
              <button
                type="button"
                onClick={() => setIsBookModalOpen(false)}
                style={styles.modalSecondaryBtn}
              >
                계속 문답 이어가기
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsBookModalOpen(false);
                  onNavigate('/main');
                }}
                style={styles.modalPrimaryBtn}
              >
                아카이브에서 확인하기
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  pageWrapper: {
    minHeight: '100vh',
    backgroundColor: '#FBF7F0',
    color: '#2C221A',
    fontFamily: "'Pretendard', -apple-system, BlinkMacSystemFont, 'Malgun Gothic', sans-serif",
    display: 'flex',
    flexDirection: 'column',
  },
  header: {
    height: '72px',
    padding: '0 36px',
    borderBottom: '1px solid #ECE3D6',
    backgroundColor: '#FBF7F0',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerLeft: {
    display: 'flex',
    alignItems: 'center',
    gap: '40px',
    height: '100%',
  },
  logoBtn: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    background: 'none',
    border: 'none',
    cursor: 'pointer',
    padding: 0,
  },
  logoCircle: {
    width: '32px',
    height: '32px',
    borderRadius: '50%',
    backgroundColor: '#9B7348',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoText: {
    fontSize: '18px',
    fontWeight: 700,
    letterSpacing: '1px',
    color: '#2C221A',
    fontFamily: 'Georgia, serif',
  },
  navMenu: {
    display: 'flex',
    alignItems: 'center',
    gap: '28px',
    height: '100%',
  },
  navItem: {
    position: 'relative',
    height: '100%',
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    background: 'none',
    border: 'none',
    fontSize: '14px',
    fontWeight: 500,
    color: '#8C7B6B',
    cursor: 'pointer',
    padding: '0 4px',
  },
  navItemActive: {
    color: '#2C221A',
    fontWeight: 700,
  },
  navIcon: {
    fontSize: '13px',
  },
  activeUnderline: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: '2px',
    backgroundColor: '#9B7348',
  },
  headerRight: {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
  },
  profileChip: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    background: 'transparent',
    border: 'none',
    cursor: 'pointer',
    padding: '6px 10px',
    borderRadius: '12px',
  },
  profileAvatar: {
    width: '32px',
    height: '32px',
    borderRadius: '50%',
    backgroundColor: '#D6B894',
    color: '#FFF',
    fontWeight: 700,
    fontSize: '13px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileTextBox: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-start',
  },
  profileName: {
    fontSize: '13px',
    fontWeight: 700,
    color: '#2C221A',
  },
  profileSub: {
    fontSize: '11px',
    color: '#9E8C7A',
  },
  logoutBtn: {
    fontSize: '12px',
    color: '#7D6E60',
    backgroundColor: '#F2EAE0',
    border: '1px solid #E3D8CA',
    borderRadius: '8px',
    padding: '6px 10px',
    cursor: 'pointer',
  },
  mainBody: {
    flex: 1,
    display: 'flex',
    maxWidth: '1240px',
    width: '100%',
    margin: '0 auto',
  },
  sidebar: {
    width: '280px',
    borderRight: '1px solid #ECE3D6',
    padding: '32px 24px',
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'space-between',
  },
  sidebarTitle: {
    margin: '0 0 10px',
    fontSize: '22px',
    fontWeight: 700,
    color: '#2C221A',
    fontFamily: 'Georgia, serif',
  },
  sidebarDesc: {
    margin: '0 0 24px',
    fontSize: '13px',
    lineHeight: 1.6,
    color: '#8C7B6B',
  },
  stageList: {
    display: 'flex',
    flexDirection: 'column',
    gap: '12px',
  },
  stageCard: {
    width: '100%',
    padding: '14px 16px',
    borderRadius: '14px',
    border: '1px solid #EAE0D2',
    backgroundColor: '#FBF7F0',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    cursor: 'pointer',
    transition: 'all 0.15s ease',
  },
  stageCardActive: {
    backgroundColor: '#EFE4D4',
    border: '1.5px solid #9B7348',
  },
  stageCardLeft: {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
  },
  stageIconCircle: {
    width: '34px',
    height: '34px',
    borderRadius: '50%',
    backgroundColor: '#EFE6DA',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stageIconCircleActive: {
    backgroundColor: '#9B7348',
  },
  stageLabel: {
    fontSize: '14px',
    fontWeight: 700,
    color: '#2C221A',
  },
  stageSubtitle: {
    fontSize: '11.5px',
    color: '#8C7B6B',
    marginTop: '2px',
  },
  sidebarFooter: {
    borderTop: '1px solid #ECE3D6',
    paddingTop: '16px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    fontSize: '13px',
  },
  recordedLabel: {
    color: '#7D6E60',
    fontWeight: 500,
  },
  recordedCount: {
    color: '#9B7348',
    fontWeight: 700,
  },
  chatSection: {
    flex: 1,
    padding: '32px 48px',
    display: 'flex',
    flexDirection: 'column',
  },
  chatHeader: {
    marginBottom: '24px',
  },
  stageBadge: {
    display: 'inline-block',
    fontSize: '12px',
    fontWeight: 600,
    color: '#9B7348',
    backgroundColor: '#F2E9DC',
    padding: '4px 10px',
    borderRadius: '999px',
    marginBottom: '10px',
  },
  mainHeading: {
    margin: '0 0 6px',
    fontSize: '26px',
    fontWeight: 700,
    color: '#2C221A',
    fontFamily: 'Georgia, serif',
  },
  subHeading: {
    margin: 0,
    fontSize: '13.5px',
    color: '#8C7B6B',
  },
  messagesContainer: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    gap: '18px',
    overflowY: 'auto',
    maxHeight: '420px',
    paddingRight: '6px',
    marginBottom: '20px',
  },
  aiRow: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: '12px',
  },
  aiAvatar: {
    width: '34px',
    height: '34px',
    borderRadius: '50%',
    backgroundColor: '#9B7348',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    marginTop: '2px',
  },
  aiBubble: {
    backgroundColor: '#EFE7DC',
    color: '#2C221A',
    padding: '16px 20px',
    borderRadius: '4px 18px 18px 18px',
    fontSize: '14px',
    lineHeight: 1.6,
    maxWidth: '460px',
  },
  userRow: {
    display: 'flex',
    alignItems: 'flex-start',
    justifyContent: 'flex-end',
    gap: '10px',
  },
  userBubble: {
    backgroundColor: '#F3EAE0',
    border: '1px solid #E6DACA',
    color: '#2C221A',
    padding: '15px 18px',
    borderRadius: '18px 4px 18px 18px',
    fontSize: '14px',
    lineHeight: 1.6,
    maxWidth: '440px',
  },
  userAvatar: {
    width: '32px',
    height: '32px',
    borderRadius: '50%',
    backgroundColor: '#EFE6DA',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: '14px',
    flexShrink: 0,
  },
  voiceRow: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: '12px',
  },
  voiceBubble: {
    backgroundColor: '#FBF7F0',
    border: '1px solid #E2D5C3',
    borderRadius: '16px',
    padding: '14px 18px',
    minWidth: '340px',
    maxWidth: '460px',
  },
  voiceTopLabel: {
    fontSize: '11.5px',
    fontWeight: 600,
    color: '#8C7B6B',
    marginBottom: '10px',
  },
  voicePlayerRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
  },
  playBtn: {
    width: '28px',
    height: '28px',
    borderRadius: '50%',
    border: '1px solid #D8C9B6',
    backgroundColor: '#F5EDE2',
    color: '#9B7348',
    fontSize: '11px',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  waveformBars: {
    display: 'flex',
    alignItems: 'center',
    gap: '3px',
    flex: 1,
    height: '28px',
  },
  waveBar: {
    width: '3px',
    borderRadius: '2px',
    transition: 'background-color 0.2s',
  },
  voiceDuration: {
    fontSize: '12px',
    color: '#8C7B6B',
    fontVariantNumeric: 'tabular-nums',
  },
  replayBtn: {
    width: '24px',
    height: '24px',
    borderRadius: '50%',
    border: '1px solid #E0D3C2',
    backgroundColor: '#FFF',
    color: '#8C7B6B',
    fontSize: '12px',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  voiceTranscriptText: {
    marginTop: '8px',
    fontSize: '12.5px',
    color: '#5C4B3B',
    lineHeight: 1.5,
  },
  inputCard: {
    backgroundColor: '#FBF7F0',
    border: '1px solid #E2D5C3',
    borderRadius: '16px',
    padding: '16px 18px',
    display: 'flex',
    flexDirection: 'column',
    gap: '10px',
  },
  textarea: {
    width: '100%',
    minHeight: '54px',
    border: 'none',
    outline: 'none',
    resize: 'none',
    backgroundColor: 'transparent',
    fontSize: '14px',
    color: '#2C221A',
    fontFamily: 'inherit',
    lineHeight: 1.5,
  },
  inputToolbar: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  voiceActionGroup: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
  },
  voiceRecordBtn: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '8px',
    background: 'none',
    border: 'none',
    padding: '4px 8px 4px 0',
    cursor: 'pointer',
    fontSize: '13.5px',
    fontWeight: 600,
    color: '#3E2D1E',
  },
  voiceRecordBtnActive: {
    color: '#C62828',
  },
  micCircle: {
    width: '34px',
    height: '34px',
    borderRadius: '50%',
    backgroundColor: '#9B7348',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  clearTextBtn: {
    background: 'none',
    border: '1px solid #DFD3C3',
    borderRadius: '8px',
    padding: '4px 10px',
    fontSize: '12px',
    color: '#7D6E60',
    cursor: 'pointer',
  },
  sendBtn: {
    width: '36px',
    height: '36px',
    borderRadius: '10px',
    border: 'none',
    backgroundColor: '#9B7348',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'pointer',
  },
  bottomActionBar: {
    marginTop: '16px',
    display: 'flex',
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  generateBookBtn: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '8px',
    padding: '10px 18px',
    borderRadius: '10px',
    border: '1px solid #B59572',
    backgroundColor: '#FBF7F0',
    color: '#3E2D1E',
    fontSize: '13.5px',
    fontWeight: 600,
    cursor: 'pointer',
  },
  modalBackdrop: {
    position: 'fixed',
    inset: 0,
    backgroundColor: 'rgba(44, 34, 26, 0.45)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1000,
    padding: '20px',
  },
  modalBox: {
    backgroundColor: '#FBF7F0',
    borderRadius: '20px',
    border: '1px solid #E2D5C3',
    maxWidth: '640px',
    width: '100%',
    maxHeight: '82vh',
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
  },
  modalHeader: {
    padding: '20px 24px',
    borderBottom: '1px solid #ECE3D6',
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  modalTitle: {
    margin: '0 0 4px',
    fontSize: '20px',
    fontWeight: 700,
    color: '#2C221A',
    fontFamily: 'Georgia, serif',
  },
  modalSub: {
    margin: 0,
    fontSize: '13px',
    color: '#8C7B6B',
  },
  modalCloseBtn: {
    background: 'none',
    border: 'none',
    fontSize: '18px',
    color: '#8C7B6B',
    cursor: 'pointer',
  },
  modalContent: {
    padding: '20px 24px',
    overflowY: 'auto',
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    gap: '18px',
  },
  chapterSection: {
    backgroundColor: '#FFF',
    border: '1px solid #EAE0D2',
    borderRadius: '14px',
    padding: '16px 20px',
  },
  chapterTitle: {
    margin: '0 0 8px',
    fontSize: '15px',
    fontWeight: 700,
    color: '#9B7348',
  },
  chapterBody: {
    margin: 0,
    fontSize: '14px',
    lineHeight: 1.75,
    color: '#2C221A',
    whiteSpace: 'pre-wrap',
  },
  modalFooter: {
    padding: '16px 24px',
    borderTop: '1px solid #ECE3D6',
    display: 'flex',
    justifyContent: 'flex-end',
    gap: '10px',
  },
  modalSecondaryBtn: {
    padding: '10px 16px',
    borderRadius: '10px',
    border: '1px solid #D8C9B6',
    backgroundColor: '#F3EAE0',
    color: '#3E2D1E',
    fontSize: '13px',
    fontWeight: 600,
    cursor: 'pointer',
  },
  modalPrimaryBtn: {
    padding: '10px 18px',
    borderRadius: '10px',
    border: 'none',
    backgroundColor: '#9B7348',
    color: '#FFF',
    fontSize: '13px',
    fontWeight: 600,
    cursor: 'pointer',
  },
};