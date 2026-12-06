require('dotenv').config();

const express = require('express');
const path = require('path');
const cors = require('cors');
const { HttpError } = require('./middleware/auth');

const authRouter = require('./routes/auth');
const diariesRouter = require('./routes/diaries');
const interviewsRouter = require('./routes/interviews');
const {
  router: deadmanRouter,
  processDeadmanSwitchLifecycle,
} = require('./routes/deadman');
const { store, saveStoreToDisk, resetStore } = require('./db/store');
const {
  router: timeCapsulesRouter,
  processTimeCapsuleLifecycle,
} = require('./routes/timeCapsules');

const app = express();
const PORT = process.env.PORT || 4000;
const PUBLIC_BASE_URL = (
  process.env.PUBLIC_BASE_URL || 'http://medelivery.duckdns.org'
).replace(/\/+$/, '');
const ENABLE_DEV_ENDPOINTS = process.env.ENABLE_DEV_ENDPOINTS === 'true';

const corsOrigin = process.env.CORS_ORIGIN
  ? process.env.CORS_ORIGIN.split(',').map((s) => s.trim())
  : true;

app.use(cors({ origin: corsOrigin }));
app.use(express.json({ limit: "50mb" }));

// 모든 데이터 변경 요청(POST, PUT, PATCH, DELETE) 완료 시 자동으로 로컬 파일(data.json)에 저장
app.use((req, res, next) => {
  res.on('finish', () => {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
      saveStoreToDisk();
    }
  });
  next();
});

/* ------------------------------------------------------------------ */
/* 구현된 API 라우트 등록                                              */
/* ------------------------------------------------------------------ */
// 1. 회원가입 및 로그인 (/api/auth)
app.use('/api/auth', authRouter);

// 2. 고인 다이어리 - 일기장 (/api/diaries)
app.use('/api/diaries', diariesRouter);

// 3. AI 자서전 인터뷰 (/api/interviews)
app.use('/api/interviews', interviewsRouter);

// 4. 타임캡슐 (/api/time-capsules)
app.use('/api/time-capsules', timeCapsulesRouter);

// 5. 데드맨 스위치 및 유족 통합 아카이브 전달 (/api/deadman)
app.use('/api/deadman', deadmanRouter);

// 헬스체크
app.get('/health', (req, res) => {
  res.status(200).json({ status: 'ok', service: 'MEDELIVERY Backend API' });
});

// 현재 디스크(.medelivery-data.json)에 저장된 전체 데이터 요약 조회 (개발 모드 전용)
app.get('/api/store-status', (req, res) => {
  if (!ENABLE_DEV_ENDPOINTS) {
    return res.status(403).json({
      success: false,
      error: { status: 403, message: '운영 환경에서는 비활성화된 엔드포인트입니다.' },
    });
  }
  res.status(200).json({
    success: true,
    counts: {
      users: store.users.length,
      diaries: store.diaries.length,
      interviews: store.interviews.length,
      interviewQs: store.interviewQs.length,
      time_capsules: store.time_capsules.length,
    },
    users: store.users.map((u) => ({
      user_id: u.user_id,
      account_id: u.account_id,
      username: u.username,
      emergency_contact: u.emergency_contact,
      created_at: u.created_at,
    })),
  });
});

// 테스트용 전체 데이터 1초 초기화 API (개발 모드 전용)
app.post('/api/reset-store', (req, res) => {
  if (!ENABLE_DEV_ENDPOINTS) {
    return res.status(403).json({
      success: false,
      error: { status: 403, message: '운영 환경에서는 비활성화된 엔드포인트입니다.' },
    });
  }
  resetStore();
  res.status(200).json({
    success: true,
    message: '모든 로컬 저장 데이터(data.json)가 초기 상태로 깨끗하게 리셋되었습니다.',
  });
});

// 수신자 전용 타임캡슐 6자리 보안 초대 코드 입력 & PDF 다운로드 페이지 (/capsule-view)
app.get('/capsule-view', (req, res) => {
  res.sendFile(path.join(__dirname, 'capsule-view.html'));
});

// .env 설정 없이 발송된 이메일 원본을 브라우저에서 바로 확인하는 내장 웹 메일함 뷰어 (/email-preview/:id)
app.get('/email-preview/:id', (req, res) => {
  const notif = store.notifications.find(
    (n) => n.notification_id === Number(req.params.id)
  );
  if (!notif) {
    return res.status(404).send('<h3>발송된 이메일 내역을 찾을 수 없습니다.</h3>');
  }
  res.send(`
    <!DOCTYPE html>
    <html lang="ko">
    <head>
      <meta charset="UTF-8" />
      <title>[받은편지함 미리보기] ${notif.capsule_title}</title>
      <style>
        body { margin: 0; background: #E9E4DC; font-family: 'Malgun Gothic', sans-serif; padding: 28px; }
        .mail-header { max-width: 600px; margin: 0 auto 16px; background: #fff; border-radius: 12px; padding: 16px 22px; border: 1px solid #D8CFC2; font-size: 13px; line-height: 1.7; color: #2C221A; }
        .badge { background: #2E7D32; color: #fff; padding: 2px 8px; border-radius: 4px; font-size: 11px; font-weight: 700; }
      </style>
    </head>
    <body>
      <div class="mail-header">
        <div><span class="badge">받은편지함 (No-.env 테스트 메일뷰어)</span></div>
        <div><strong>보낸사람:</strong> MEDELIVERY &lt;no-reply@medelivery.kr&gt;</div>
        <div><strong>받는사람:</strong> ${notif.recipient_contact}</div>
        <div><strong>발송시각:</strong> ${new Date(notif.sent_at).toLocaleString('ko-KR')}</div>
        <div><strong>제목:</strong> [MEDELIVERY] ${notif.author_name}님이 남기신 타임캡슐("${notif.capsule_title}") 개봉일이 도래했습니다.</div>
      </div>
      ${notif.email_html}
    </body>
    </html>
  `);
});

/* ------------------------------------------------------------------ */
/* 빌드된 React 프론트엔드(frontend/dist) 정적 서빙 및 SPA 라우팅       */
/* ------------------------------------------------------------------ */
const frontendDistPath = path.join(__dirname, '../frontend/dist');
app.use(express.static(frontendDistPath));

// /api 로 시작하지 않는 모든 경로(/, /login, /main, /diaries 등)는 React index.html 반환
app.get(/^(?!\/api).*/, (req, res) => {
  res.sendFile(path.join(frontendDistPath, 'index.html'));
});

/* ------------------------------------------------------------------ */
/* 자동 스케줄러 (10초마다 타임캡슐 개봉일 & 데드맨 스위치 미접속 감지 및 이메일 발송) */
/* ------------------------------------------------------------------ */
setInterval(() => {
  processTimeCapsuleLifecycle(PUBLIC_BASE_URL);
  processDeadmanSwitchLifecycle(PUBLIC_BASE_URL);
}, 10 * 1000);

/* ------------------------------------------------------------------ */
/* 공통 에러 처리                                                      */
/* ------------------------------------------------------------------ */
app.use((req, res) => {
  res.status(404).json({
    success: false,
    error: { status: 404, message: '요청한 API 경로를 찾을 수 없습니다.' },
  });
});

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({
      success: false,
      error: { status: 400, message: '요청 본문이 올바른 JSON 형식이 아닙니다.' },
    });
  }

  if (err instanceof HttpError) {
    return res.status(err.status).json({
      success: false,
      error: { status: err.status, message: err.message },
    });
  }

  console.error('[MEDELIVERY 서버 오류]', err);
  res.status(500).json({
    success: false,
    error: { status: 500, message: '서버 내부 오류가 발생했습니다.' },
  });
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`MEDELIVERY API 서버 실행 중: http://localhost:${PORT}`);
  });
}

module.exports = app;