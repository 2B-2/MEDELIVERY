const express = require('express');
const { store, seq, saveStoreToDisk } = require('../db/store');
const { HttpError, asyncHandler, authenticate } = require('../middleware/auth');

const router = express.Router();

// 모든 AI 자서전 인터뷰 API는 로그인 인증 필요 (호출 시 last_active_at 자동 갱신)
router.use(authenticate);

const GROQ_API_URL = 'https://api.groq.com/openai/v1/chat/completions';
const AUTOBIOGRAPHY_PREFIX = '[자서전 완성본]\n';

/**
 * Groq Chat Completions 호출 헬퍼
 */
async function callGroqChat({
  systemPrompt,
  userPrompt,
  model = 'llama-3.1-8b-instant',
  temperature = 0.7,
}) {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) return null;

  const response = await fetch(GROQ_API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`Groq HTTP ${response.status}: ${errText}`);
  }

  const json = await response.json();
  return json.choices?.[0]?.message?.content?.trim() || null;
}

/**
 * [1. AI 인터뷰 질문 생성기 — Groq LLM 자동 연동]
 * - GROQ_API_KEY가 .env에 설정되어 있으면 Groq LLM이 이전 대화를 읽고 다음 질문을 생성합니다.
 * - 키가 없거나 호출이 실패하면 단원 주제와 문답 단계에 맞춰 내장 인터뷰 질문이 자동 생성됩니다.
 */
async function generateNextAiQuestion(chapterName, previousQuestions = []) {
  const pureQna = previousQuestions.filter(
    (q) => !String(q.question_answer).startsWith('[자서전 완성본]')
  );
  const stepIndex = pureQna.length;
  const chapter = String(chapterName || '').trim();

  if (process.env.GROQ_API_KEY) {
    try {
      const historyText = pureQna.map((q) => q.question_answer).join('\n\n');
      const aiText = await callGroqChat({
        model: 'llama-3.1-8b-instant',
        temperature: 0.7,
        systemPrompt:
          '당신은 사용자의 인생 이야기를 따뜻하고 깊이 있게 이끌어내는 자서전 인터뷰어입니다. 반드시 자연스러운 한국어로만 답변하며, "Q:" 같은 접두사나 부가 설명 없이 질문 한두 문장만 출력하세요.',
        userPrompt: `현재 자서전 단원 주제는 「${chapter}」입니다.
지금까지의 문답 기록:
${historyText || '(아직 문답 없음 - 첫 질문을 해주세요)'}

위 맥락에 이어서 사용자가 그때의 기억과 감정을 생생하게 떠올릴 수 있는 따뜻하고 구체적인 다음 질문 1개만 작성해 주세요.`,
      });

      if (aiText) return aiText;
    } catch (err) {
      console.warn(
        '[AI Interview] Groq API 호출 실패, 내장 시나리오로 대체합니다:',
        err.message
      );
    }
  }

  const defaultFlow = [
    `「${chapter}」 단원을 시작해 볼까요? 이 시기를 떠올렸을 때 가장 먼저 생각나는 장면이나 장소는 어디인가요?`,
    `그 당시 함께했던 사람들 중에서 지금도 마음속에 깊이 남아 있는 분과 그분과의 일화를 들려주세요.`,
    `그 시절에 겪었던 가장 큰 도전이나 전환점은 무엇이었나요? 그때 어떤 마음으로 이겨내셨는지 궁금합니다.`,
    `시간이 흐른 지금 돌이켜볼 때, 그 시절의 나에게 꼭 해주고 싶은 한마디가 있다면 무엇인가요?`,
    `마지막으로 「${chapter}」 단원을 읽게 될 소중한 가족이나 후손들에게 전하고 싶은 삶의 지혜를 남겨주세요.`,
  ];

  if (stepIndex < defaultFlow.length) {
    return defaultFlow[stepIndex];
  }

  return `「${chapter}」에 대해 더 남기고 싶은 소중한 기억이나 에피소드가 있다면 자유롭게 들려주세요. (${stepIndex + 1}번째 질문)`;
}

/**
 * [2. 문답(Q&A) 기반 1인칭 자서전 본문 자동 생성기 — Groq LLM & 내장 에디터 호환]
 */
async function buildAutobiographyFromQna(chapterName, questions = []) {
  const pureQna = questions.filter(
    (q) => !String(q.question_answer).startsWith('[자서전 완성본]')
  );

  if (pureQna.length === 0) {
    return '';
  }

  if (process.env.GROQ_API_KEY) {
    try {
      const historyText = pureQna.map((q) => q.question_answer).join('\n\n');
      const story = await callGroqChat({
        model: 'llama-3.3-70b-versatile',
        temperature: 0.75,
        systemPrompt:
          '당신은 인터뷰 기록을 바탕으로 감동적인 자서전을 집필하는 전문 작가입니다. 반드시 유려한 한국어 1인칭("나") 시점 산문(2~3문단)으로만 작성하고, 불필요한 머리말이나 해설은 붙이지 마세요.',
        userPrompt: `다음은 사용자의 자서전 단원 「${chapterName}」에 대한 인터뷰 문답 기록입니다.
${historyText}

위 문답에서 사용자가 대답한 내용을 바탕으로, 따뜻하고 진솔한 1인칭 자서전 본문으로 자연스럽게 엮어서 작성해 주세요.`,
      });

      if (story) return story;
    } catch (err) {
      console.warn(
        '[AI Autobiography] Groq 자서전 생성 실패, 내장 자서전 편집기로 대체합니다:',
        err.message
      );
    }
  }

  const answers = pureQna.map((q) => {
    const raw = String(q.question_answer);
    const parts = raw.split(/\nA:\s*/);
    return parts.length > 1 ? parts.slice(1).join(' ').trim() : raw.trim();
  });

  const intro = `『${chapterName}』 — 나의 기억을 돌아보며\n\n`;
  const bodyParagraphs = answers
    .map((ans, idx) => {
      if (idx === 0) return `그 시절을 떠올리면 마음 한켠이 따뜻해진다. ${ans}`;
      if (idx === 1) return `또한 그때의 소중한 인연과 순간들도 잊을 수 없다. ${ans}`;
      if (idx === answers.length - 1 && answers.length > 2) {
        return `돌이켜보면 그 모든 시간들이 지금의 나를 만들었다. ${ans}`;
      }
      return ans;
    })
    .join('\n\n');

  return `${intro}${bodyParagraphs}`;
}

/**
 * 단원 번호(interview_id) 및 질문 번호(question_id) 재정렬 헬퍼
 * - MySQL PRIMARY KEY(question_id) 중복을 막기 위해 전체 interviewQs 테이블 기준으로 고유 번호(1..N)를 부여합니다.
 */
function reindexUserInterviews(userId) {
  const userInterviews = store.interviews.filter((i) => i.user_id === userId);
  const idMap = new Map();

  userInterviews.forEach((itv, idx) => {
    const oldId = itv.interview_id;
    const newId = idx + 1;
    idMap.set(oldId, newId);
    itv.interview_id = newId;
  });

  store.interviewQs.forEach((q) => {
    if (idMap.has(q.interview_id)) {
      q.interview_id = idMap.get(q.interview_id);
    }
  });

  seq.interview_id = store.interviews.length + 1;
}

function reindexInterviewQuestions() {
  store.interviewQs.forEach((q, idx) => {
    q.question_id = idx + 1;
  });
  seq.question_id = store.interviewQs.length + 1;
}

/**
 * 저장된 [자서전 완성본] 텍스트 추출 헬퍼
 */
function getSavedAutobiographyText(interview, questions = []) {
  const savedRecord = questions.find((q) =>
    String(q.question_answer).startsWith('[자서전 완성본]')
  );
  if (savedRecord) {
    return String(savedRecord.question_answer)
      .replace(/^\[자서전 완성본\]\s*/, '')
      .trim();
  }
  if (interview && interview.autobiography_text) {
    return interview.autobiography_text;
  }
  return '';
}

/**
 * [ITV-01] 1. AI 자서전 인터뷰 단원 생성 (POST /api/interviews)
 */
router.post(
  '/',
  asyncHandler(async (req, res) => {
    const { chapter_name } = req.body || {};

    if (!chapter_name || !String(chapter_name).trim()) {
      throw new HttpError(400, '자서전 단원명(chapter_name)을 입력해 주세요.');
    }

    const trimmedChapter = String(chapter_name).trim();
    if (trimmedChapter.length > 100) {
      throw new HttpError(400, '자서전 단원명(chapter_name)은 100자 이하로 입력해 주세요.');
    }

    const myInterviewCount = store.interviews.filter(
      (i) => i.user_id === req.user.user_id
    ).length;

    const firstAiQuestion = await generateNextAiQuestion(trimmedChapter, []);

    const newInterview = {
      interview_id: myInterviewCount + 1,
      user_id: req.user.user_id,
      chapter_name: trimmedChapter,
      created_at: new Date().toISOString(),
      next_ai_question: firstAiQuestion,
      autobiography_text: '',
    };

    store.interviews.push(newInterview);
    reindexUserInterviews(req.user.user_id);
    saveStoreToDisk();

    res.status(201).json({
      success: true,
      message: '자서전 단원이 생성되었으며 첫 번째 AI 질문이 준비되었습니다.',
      data: {
        interview_id: newInterview.interview_id,
        user_id: newInterview.user_id,
        chapter_name: newInterview.chapter_name,
        created_at: newInterview.created_at,
      },
      next_ai_question: firstAiQuestion,
    });
  })
);

/**
 * [ITV-01] 2. 내 자서전 단원 목록 조회 (GET /api/interviews)
 */
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const myInterviews = store.interviews
      .filter((i) => i.user_id === req.user.user_id)
      .sort((a, b) => a.interview_id - b.interview_id)
      .map((i) => ({
        interview_id: i.interview_id,
        user_id: i.user_id,
        chapter_name: i.chapter_name,
        created_at: i.created_at,
      }));

    res.status(200).json({
      success: true,
      data: myInterviews,
    });
  })
);

/**
 * [ITV-02] 3. 자서전 본문 최종 확정 및 수정 저장 (POST /api/interviews/message)
 * - 프론트엔드 AutobiographyEditPage.tsx / AutobiographyPage.tsx 의 저장 요청 처리
 * - interview_id가 없으면 새 단원을 자동 생성하고, 있으면 기존 단원의 제목과 자서전 완성본을 갱신합니다.
 */
router.post(
  '/message',
  asyncHandler(async (req, res) => {
    const { interview_id, chapter_name, user_answer } = req.body || {};

    if (!user_answer || !String(user_answer).trim()) {
      throw new HttpError(400, '저장할 자서전 본문 내용(user_answer)을 입력해 주세요.');
    }

    const trimmedContent = String(user_answer).trim();
    const trimmedChapter =
      chapter_name && String(chapter_name).trim()
        ? String(chapter_name).trim().slice(0, 100)
        : '나의 자서전';

    let interview = null;
    if (interview_id) {
      interview = store.interviews.find(
        (i) => i.interview_id === Number(interview_id) && i.user_id === req.user.user_id
      );
    }

    if (!interview) {
      const myInterviewCount = store.interviews.filter(
        (i) => i.user_id === req.user.user_id
      ).length;
      interview = {
        interview_id: myInterviewCount + 1,
        user_id: req.user.user_id,
        chapter_name: trimmedChapter,
        created_at: new Date().toISOString(),
        next_ai_question: '',
        autobiography_text: trimmedContent,
      };
      store.interviews.push(interview);
      reindexUserInterviews(req.user.user_id);
    } else {
      interview.chapter_name = trimmedChapter;
      interview.autobiography_text = trimmedContent;
    }

    // 기존 [자서전 완성본] 레코드가 있으면 덮어쓰고, 없으면 새로 추가
    let finalRecord = store.interviewQs.find(
      (q) =>
        q.interview_id === interview.interview_id &&
        String(q.question_answer).startsWith('[자서전 완성본]')
    );

    if (finalRecord) {
      finalRecord.question_answer = `${AUTOBIOGRAPHY_PREFIX}${trimmedContent}`;
    } else {
      finalRecord = {
        question_id: store.interviewQs.length + 1,
        interview_id: interview.interview_id,
        question_answer: `${AUTOBIOGRAPHY_PREFIX}${trimmedContent}`,
      };
      store.interviewQs.push(finalRecord);
      reindexInterviewQuestions();
    }

    saveStoreToDisk();

    res.status(200).json({
      success: true,
      message: '자서전이 최종 확정되어 저장되었습니다.',
      data: {
        interview_id: interview.interview_id,
        question_id: finalRecord.question_id,
        chapter_name: interview.chapter_name,
        autobiography_text: trimmedContent,
      },
    });
  })
);

/**
 * [ITV-02] 4. 단원별 AI 질문·사용자 답변 기록 저장 & 자서전 자동 갱신 (POST /api/interviews/:interview_id/questions)
 */
router.post(
  '/:interview_id/questions',
  asyncHandler(async (req, res) => {
    const interviewId = Number(req.params.interview_id);
    const interview = store.interviews.find(
      (i) => i.interview_id === interviewId && i.user_id === req.user.user_id
    );

    if (!interview) {
      throw new HttpError(404, '해당 자서전 단원(interview_id)을 찾을 수 없습니다.');
    }

    const body = req.body || {};
    const existingQs = store.interviewQs.filter(
      (q) => q.interview_id === interview.interview_id
    );

    let combinedQuestionAnswer = body.question_answer
      ? String(body.question_answer).trim()
      : '';

    if (!combinedQuestionAnswer) {
      const answerText = body.answer ? String(body.answer).trim() : '';
      if (!answerText) {
        throw new HttpError(
          400,
          '질문·답변 기록(question_answer) 또는 사용자 답변(answer)을 입력해 주세요.'
        );
      }
      const questionText =
        body.question && String(body.question).trim()
          ? String(body.question).trim()
          : interview.next_ai_question ||
            (await generateNextAiQuestion(interview.chapter_name, existingQs));

      combinedQuestionAnswer = `Q: ${questionText}\nA: ${answerText}`;
    }

    const newRecord = {
      question_id: store.interviewQs.length + 1,
      interview_id: interview.interview_id,
      question_answer: combinedQuestionAnswer,
    };

    store.interviewQs.push(newRecord);
    reindexInterviewQuestions();

    const updatedQs = store.interviewQs.filter(
      (q) => q.interview_id === interview.interview_id
    );

    // 답변이 새로 추가될 때만 AI 호출하여 다음 질문과 자서전 초안을 갱신 후 캐싱
    const [nextAiQuestion, autobiographyText] = await Promise.all([
      generateNextAiQuestion(interview.chapter_name, updatedQs),
      buildAutobiographyFromQna(interview.chapter_name, updatedQs),
    ]);

    interview.next_ai_question = nextAiQuestion;
    interview.autobiography_text = autobiographyText;
    saveStoreToDisk();

    res.status(201).json({
      success: true,
      message: 'AI 질문·답변 기록이 저장되었으며 자서전 본문이 자동 생성되었습니다.',
      data: newRecord,
      next_ai_question: nextAiQuestion,
      autobiography_text: autobiographyText,
    });
  })
);

/**
 * [ITV-02] 5. 단원별 질문·답변 기록 및 자서전 본문 조회 (GET /api/interviews/:interview_id/questions)
 * - 이미 생성/저장된 자서전 본문과 다음 AI 질문이 있으면 Groq API를 불필요하게 재호출하지 않고 즉시 반환합니다.
 */
const getInterviewQuestionsHandler = asyncHandler(async (req, res) => {
  const interviewId = Number(req.params.interview_id);
  const interview = store.interviews.find(
    (i) => i.interview_id === interviewId && i.user_id === req.user.user_id
  );

  if (!interview) {
    throw new HttpError(404, '해당 자서전 단원(interview_id)을 찾을 수 없습니다.');
  }

  const questions = store.interviewQs
    .filter((q) => q.interview_id === interview.interview_id)
    .sort((a, b) => a.question_id - b.question_id);

  let nextAiQuestion = interview.next_ai_question;
  let autobiographyText = getSavedAutobiographyText(interview, questions);
  let needsSave = false;

  if (!nextAiQuestion) {
    nextAiQuestion = await generateNextAiQuestion(interview.chapter_name, questions);
    interview.next_ai_question = nextAiQuestion;
    needsSave = true;
  }

  if (!autobiographyText && questions.length > 0) {
    autobiographyText = await buildAutobiographyFromQna(interview.chapter_name, questions);
    interview.autobiography_text = autobiographyText;
    needsSave = true;
  }

  if (needsSave) {
    saveStoreToDisk();
  }

  res.status(200).json({
    success: true,
    data: {
      interview_id: interview.interview_id,
      user_id: interview.user_id,
      chapter_name: interview.chapter_name,
      created_at: interview.created_at,
      questions,
      autobiography_text: autobiographyText,
    },
    next_ai_question: nextAiQuestion,
  });
});

router.get('/:interview_id/questions', getInterviewQuestionsHandler);
router.get('/:interview_id', getInterviewQuestionsHandler);

/**
 * [ITV-01] 6. 자서전 단원 삭제 (DELETE /api/interviews/:interview_id)
 */
router.delete(
  '/:interview_id',
  asyncHandler(async (req, res) => {
    const interviewId = Number(req.params.interview_id);
    const index = store.interviews.findIndex(
      (i) => i.interview_id === interviewId && i.user_id === req.user.user_id
    );

    if (index === -1) {
      throw new HttpError(404, '삭제할 자서전 단원을 찾을 수 없습니다.');
    }

    store.interviews.splice(index, 1);
    store.interviewQs = store.interviewQs.filter(
      (q) => q.interview_id !== interviewId
    );

    reindexUserInterviews(req.user.user_id);
    reindexInterviewQuestions();
    saveStoreToDisk();

    const remaining = store.interviews
      .filter((i) => i.user_id === req.user.user_id)
      .map((i) => ({
        interview_id: i.interview_id,
        user_id: i.user_id,
        chapter_name: i.chapter_name,
        created_at: i.created_at,
      }));

    res.status(200).json({
      success: true,
      message: `${interviewId}번 자서전 단원이 삭제되었으며 단원 번호가 순서대로 앞당겨졌습니다.`,
      data: remaining,
    });
  })
);

/**
 * [ITV-03] 7. 자서전 본문 및 단원 제목 최종 수정·확정 저장 (RESTful PUT/PATCH/POST 대응)
 */
const finalizeAutobiographyHandler = asyncHandler(async (req, res) => {
  const interviewId = Number(req.params.interview_id);
  const interview = store.interviews.find(
    (i) => i.interview_id === interviewId && i.user_id === req.user.user_id
  );

  if (!interview) {
    throw new HttpError(404, '해당 자서전 단원(interview_id)을 찾을 수 없습니다.');
  }

  const body = req.body || {};

  // 1) 단원 제목(chapter_name 또는 title) 업데이트
  const newTitle = body.chapter_name ?? body.title;
  if (newTitle !== undefined && String(newTitle).trim()) {
    const trimmedTitle = String(newTitle).trim();
    if (trimmedTitle.length > 100) {
      throw new HttpError(400, '자서전 단원명은 100자 이하로 입력해 주세요.');
    }
    interview.chapter_name = trimmedTitle;
  }

  // 2) 수정된 자서전 본문 저장 (프론트엔드 필드명 변형 모두 대응)
  const finalText =
    body.autobiography_text ??
    body.user_answer ??
    body.content ??
    body.text ??
    body.autobiography ??
    '';

  let finalRecord = null;
  if (String(finalText).trim()) {
    const trimmedContent = String(finalText).trim();
    interview.autobiography_text = trimmedContent;

    finalRecord = store.interviewQs.find(
      (q) =>
        q.interview_id === interview.interview_id &&
        String(q.question_answer).startsWith('[자서전 완성본]')
    );

    if (finalRecord) {
      finalRecord.question_answer = `${AUTOBIOGRAPHY_PREFIX}${trimmedContent}`;
    } else {
      finalRecord = {
        question_id: store.interviewQs.length + 1,
        interview_id: interview.interview_id,
        question_answer: `${AUTOBIOGRAPHY_PREFIX}${trimmedContent}`,
      };
      store.interviewQs.push(finalRecord);
      reindexInterviewQuestions();
    }
  }

  saveStoreToDisk();

  res.status(200).json({
    success: true,
    message: '자서전 수정 내용이 최종 확정되어 저장되었습니다.',
    data: {
      interview_id: interview.interview_id,
      user_id: interview.user_id,
      question_id: finalRecord ? finalRecord.question_id : null,
      chapter_name: interview.chapter_name,
      autobiography_text: interview.autobiography_text || '',
    },
  });
});

// 프론트엔드에서 호출할 수 있는 수정/확정 경로 일괄 등록
router.put('/:interview_id', finalizeAutobiographyHandler);
router.patch('/:interview_id', finalizeAutobiographyHandler);
router.post('/:interview_id/finalize', finalizeAutobiographyHandler);
router.put('/:interview_id/autobiography', finalizeAutobiographyHandler);
router.post('/:interview_id/autobiography', finalizeAutobiographyHandler);

module.exports = router;