const express = require('express');
const { store, seq, saveStoreToDisk } = require('../db/store');
const { HttpError, asyncHandler, authenticate } = require('../middleware/auth');

const router = express.Router();

// 모든 일기장 API는 로그인 인증 필요 (호출 시 last_active_at 자동 갱신)
router.use(authenticate);

// 한국 시간(KST) 기준 YYYY-MM-DD 날짜 문자열 추출 헬퍼
function toDateString(isoStr) {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (isNaN(d.getTime())) return String(isoStr).slice(0, 10);
  const kst = new Date(d.getTime() + 9 * 60 * 60 * 1000);
  return kst.toISOString().slice(0, 10);
}

/**
 * 프론트엔드에서 넘어오는 다양한 이미지 필드명 통합 추출 헬퍼
 */
function extractImageValue(body = {}) {
  const candidates = [
    body.image_url,
    body.image,
    body.photo_url,
    body.photo,
    body.img,
    body.picture,
    body.attachment,
    Array.isArray(body.images) ? body.images[0] : undefined,
  ];
  const found = candidates.find((v) => v !== undefined && v !== null && String(v).trim() !== '');
  return found ? String(found).trim() : null;
}

/**
 * 일기 번호(diary_id) 재정렬 헬퍼
 */
function reindexUserDiaries(userId) {
  const userDiaries = store.diaries.filter((d) => d.user_id === userId);
  userDiaries.forEach((diary, idx) => {
    diary.diary_id = idx + 1;
  });
  seq.diary_id = userDiaries.length + 1;
}

/**
 * [MEM-01] 1. 일기 작성 및 저장 (POST /api/diaries)
 */
router.post(
  '/',
  asyncHandler(async (req, res) => {
    const body = req.body || {};
    const { title, content, created_at } = body;

    if (!title || !content || !String(title).trim() || !String(content).trim()) {
      throw new HttpError(400, '일기 제목(title)과 본문(content)을 모두 입력해 주세요.');
    }

    const trimmedTitle = String(title).trim();
    if (trimmedTitle.length > 200) {
      throw new HttpError(400, '일기 제목(title)은 200자 이하로 입력해 주세요.');
    }

    let createdAtIso = new Date().toISOString();
    if (created_at) {
      const parsed = new Date(created_at);
      if (!isNaN(parsed.getTime())) {
        createdAtIso = parsed.toISOString();
      }
    }

    const myDiaryCount = store.diaries.filter((d) => d.user_id === req.user.user_id).length;
    const imageValue = extractImageValue(body);

    const newDiary = {
      diary_id: myDiaryCount + 1,
      user_id: req.user.user_id,
      title: trimmedTitle,
      content: String(content).trim(),
      created_at: createdAtIso,
      ...(imageValue ? { image_url: imageValue, image: imageValue } : {}),
    };

    store.diaries.push(newDiary);
    reindexUserDiaries(req.user.user_id);
    saveStoreToDisk();

    res.status(201).json({
      success: true,
      message: '일기가 저장되었습니다.',
      data: newDiary,
    });
  })
);

/**
 * [MEM-02] 2. 내 일기 목록 조회 - 날짜별 보기 지원 (GET /api/diaries)
 */
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const { date } = req.query || {};

    let myDiaries = store.diaries.filter((d) => d.user_id === req.user.user_id);

    if (date && String(date).trim()) {
      const filterDate = String(date).trim();
      myDiaries = myDiaries.filter((d) => {
        const diaryDate = toDateString(d.created_at);
        return diaryDate.startsWith(filterDate) || String(d.created_at).startsWith(filterDate);
      });
    }

    myDiaries.sort((a, b) => a.diary_id - b.diary_id);

    res.status(200).json({
      success: true,
      data: myDiaries,
    });
  })
);

/**
 * [MEM-02] 3. 일기 상세 조회 (GET /api/diaries/:diary_id)
 */
router.get(
  '/:diary_id',
  asyncHandler(async (req, res) => {
    const diaryId = Number(req.params.diary_id);
    const diary = store.diaries.find(
      (d) => d.diary_id === diaryId && d.user_id === req.user.user_id
    );

    if (!diary) {
      throw new HttpError(404, '해당 일기를 찾을 수 없습니다.');
    }

    res.status(200).json({
      success: true,
      data: diary,
    });
  })
);

/**
 * [MEM-02] 4. 일기 수정 (PUT /api/diaries/:diary_id)
 */
router.put(
  '/:diary_id',
  asyncHandler(async (req, res) => {
    const diaryId = Number(req.params.diary_id);
    const diary = store.diaries.find(
      (d) => d.diary_id === diaryId && d.user_id === req.user.user_id
    );

    if (!diary) {
      throw new HttpError(404, '수정할 일기를 찾을 수 없습니다.');
    }

    const body = req.body || {};
    const { title, content } = body;

    if (title !== undefined) {
      const trimmedTitle = String(title).trim();
      if (!trimmedTitle) {
        throw new HttpError(400, '일기 제목(title)은 비워둘 수 없습니다.');
      }
      if (trimmedTitle.length > 200) {
        throw new HttpError(400, '일기 제목(title)은 200자 이하로 입력해 주세요.');
      }
      diary.title = trimmedTitle;
    }

    if (content !== undefined) {
      const trimmedContent = String(content).trim();
      if (!trimmedContent) {
        throw new HttpError(400, '일기 본문(content)은 비워둘 수 없습니다.');
      }
      diary.content = trimmedContent;
    }

    // 사진 수정 또는 삭제 처리
    const hasImageField = ['image_url', 'image', 'photo_url', 'photo', 'img', 'images'].some(
      (key) => key in body
    );
    if (hasImageField) {
      const updatedImage = extractImageValue(body);
      if (updatedImage) {
        diary.image_url = updatedImage;
        diary.image = updatedImage;
      } else {
        delete diary.image_url;
        delete diary.image;
      }
    }

    saveStoreToDisk();

    res.status(200).json({
      success: true,
      message: '일기가 수정되었습니다.',
      data: diary,
    });
  })
);

/**
 * [MEM-02] 5. 일기 삭제 (DELETE /api/diaries/:diary_id)
 */
router.delete(
  '/:diary_id',
  asyncHandler(async (req, res) => {
    const diaryId = Number(req.params.diary_id);
    const index = store.diaries.findIndex(
      (d) => d.diary_id === diaryId && d.user_id === req.user.user_id
    );

    if (index === -1) {
      throw new HttpError(404, '삭제할 일기를 찾을 수 없습니다.');
    }

    store.diaries.splice(index, 1);
    reindexUserDiaries(req.user.user_id);
    saveStoreToDisk();

    const remainingDiaries = store.diaries.filter((d) => d.user_id === req.user.user_id);

    res.status(200).json({
      success: true,
      message: `${diaryId}번 일기가 삭제되었으며, 전체 일기 번호가 순서대로 앞당겨졌습니다.`,
      data: remainingDiaries,
    });
  })
);

module.exports = router;