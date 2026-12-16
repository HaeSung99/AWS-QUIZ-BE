# API 변경과 새 기능

프론트가 그대로 붙일 수 있게 이번 백엔드 변경을 모았습니다. 공통 접두사는 없고, 인증은 `Authorization: Bearer <accessToken>` 입니다. 검증 실패는 `400`이고 `message`는 문자열 또는 문자열 배열입니다. 인증이 없으면 `401`이며 본문은 `{ "message": "Unauthorized", "statusCode": 401 }` 입니다.

문항을 내려주는 응답(문제집 문항, 유형별 문항, 추천, 오늘의 문제, 모의고사 진행, 오늘 복습)에는 `answer`와 `explanation`이 없습니다. 채점은 서버만 합니다. 문항 본문과 채점은 로그인해야 받을 수 있습니다.

## 문제 풀이는 로그인 필수

없어진 API: `POST /public/quiz/grade`. 비로그인 채점은 없습니다.

인증이 필요해진 경로(경로는 같고, 토큰이 없으면 `401`):

| 메서드 | 경로 | 내용 |
| --- | --- | --- |
| GET | `/public/workbooks/:workbookId/items` | 문제집 문항. 본문, 보기, `answerCount`. 정답·해설 없음 |
| GET | `/public/questions/by-category?category=&limit=` | 유형별 문항. 위와 같은 모양 |

채점은 모두 로그인한 `POST /auth/me/workbook-attempts` 입니다. 유형별 퀴즈도 이 API로 옮겼습니다. 문제집 id가 없으면 `workbookId`를 빼고 `mode`에 `category`를 넣습니다. 추천은 `recommended`, 오늘의 문제는 `daily`, 복습은 `review`입니다. 서버가 채점하고 일반 사용자 제출은 저장합니다. 관리자 제출은 기존처럼 `statsExcluded: true`, `submissionId: null`이라 통계와 복습 일정에 넣지 않습니다. `mode`가 `exam`이면 문제집 최초 정답률에는 넣지 않습니다. 모의고사 제출은 계속 `POST /auth/me/exams/:examId/submit`입니다.

```json
{
  "mode": "category",
  "answers": [
    { "questionId": "665f0c2e4f0357637f122dcd", "selected": "파랑" }
  ]
}
```

계속 공개(토큰 없음):

| 메서드 | 경로 | 내용 |
| --- | --- | --- |
| GET | `/public/workbooks` | 제목, 자격증, 문항 수, 설명, 시각. 문항 본문 없음 |
| GET | `/public/workbooks/accuracy` | 문제집 id, 제목, 정답률, 응시 수 |
| GET | `/public/question-categories` | 게시된 문제집의 유형 이름 배열. 문항 본문 없음 |
| GET | `/public/notices` | 공지 |
| POST | `/public/track-visit` | 방문 기록 |

합격 인증은 백엔드 API가 없고 프론트 화면 데이터입니다. 추천·오늘의 문제·모의고사·복습 문항과 그 채점은 원래부터 로그인 경로입니다.

프론트가 바꿀 점: 문제집 문항과 유형별 문항 요청에 액세스 토큰을 붙입니다. `POST /public/quiz/grade` 호출을 지우고, 로그인하지 않은 풀이 화면은 로그인으로 보냅니다. 로그인한 유형별 제출은 `mode: "category"`로 `POST /auth/me/workbook-attempts`를 호출합니다.

## 소셜 로그인 (Google, Kakao)

액세스 토큰은 리다이렉트 URL에 넣지 않습니다. 콜백은 60초짜리 1회용 `code`만 넘기고, 프론트가 그 코드로 로그인 응답을 받습니다.

`GET /auth/oauth/providers` (공개)

```json
{ "google": true, "kakao": false }
```

값이 true인 제공자만 버튼에 연결합니다. 필요한 환경 변수가 없으면 false입니다.

`GET /auth/oauth/:provider/start?returnTo=/mypage` (공개, `provider`는 `google` 또는 `kakao`)

`returnTo`는 `/`로 시작하는 상대 경로만 허용합니다. `//`로 시작하면 `/`로 바꿉니다. 제공자 설정이 없으면 `503`이고 문구는 `"Google 로그인이 설정되어 있지 않습니다."` 또는 `"카카오 로그인이 설정되어 있지 않습니다."`입니다. 설정이 있으면 `302`로 제공자 동의 화면에 보냅니다. Google scope는 `openid email profile`입니다.

`GET /auth/oauth/:provider/callback`은 제공자가 호출합니다. 성공하면 `302`로 아래 주소에 보냅니다.

`${FRONTEND_URL}/auth/oauth/callback?code=<exchangeCode>&returnTo=<encoded>`

실패하면 같은 경로에 `error`가 붙습니다. `error` 값: `provider_denied`, `missing_code`, `invalid_state`, `not_configured`, `provider_failed`, `unknown_provider`.

`POST /auth/oauth/exchange` (공개)

```json
{ "code": "64자 hex" }
```

성공 `201`은 `POST /auth/login`과 같은 모양입니다.

```json
{
  "accessToken": "<jwt>",
  "refreshToken": "<id.uuid>",
  "user": {
    "id": 5,
    "email": "learner@quiz.local",
    "name": "학습자",
    "role": "user",
    "targetCertificationType": null,
    "solvedWorkbookIds": [],
    "hasPassword": true,
    "oauthProviders": ["google", "kakao"]
  }
}
```

코드가 없거나, 만료(60초)됐거나, 이미 썼으면 `401` `"인증 코드가 올바르지 않거나 만료되었습니다."`

계정 연결 순서:

1. 같은 `(provider, providerUserId)`가 있으면 그 사용자로 로그인합니다.
2. 제공자가 검증된 이메일을 줬고(Google은 `email_verified === true`, Kakao는 `is_email_valid`와 `is_email_verified`가 모두 true) 그 이메일의 사용자가 있으면 그 계정에 연결합니다.
3. 아니면 비밀번호 없는 학습자 계정을 만듭니다. 검증된 이메일이 있으면 그 이메일을 저장합니다. Kakao가 이메일을 안 주거나 검증하지 않았으면 기존 계정과 합치지 않고 `kakao_<id>@oauth.local` 같은 내부 주소를 저장합니다.

`GET /auth/me` 사용자 객체에도 `hasPassword`와 `oauthProviders`가 있습니다. 로그인·가입·토큰 갱신 응답도 같습니다.

비밀번호가 없는 계정으로 `POST /auth/login`을 하면 `401` `"이메일 또는 비밀번호가 올바르지 않습니다."`입니다. `PATCH /auth/me/password`는 `400` `"비밀번호가 설정되어 있지 않습니다. 등록된 이메일이 있으면 비밀번호 재설정을 이용해 주세요."`입니다. `@oauth.local`로 비밀번호 재설정 코드를 요청하면 메일을 보내지 않고, 다른 주소와 같은 접수 문구만 돌려줍니다.

교환 코드는 서버 프로세스 메모리에만 있습니다. 인스턴스가 둘 이상이면 콜백을 받은 프로세스에서만 교환됩니다.

## 학습 달력

`GET /auth/me/study-calendar?month=2026-12` (로그인). 토큰이 없으면 `401`.

`month`를 빼면 오늘(KST, UTC+9)이 속한 달입니다. `YYYY-MM`이 아니거나 월이 01–12가 아니면 `400` `"month는 YYYY-MM 형식이어야 합니다."`

그 사용자가 그달에 남긴 `question_attempts`를 KST 날짜별로 셉니다. 문제집, 유형, 추천, 오늘의 문제, 복습, 모의고사, `mode`가 비어 있는 예전 행을 모두 포함합니다.

```json
{
  "month": "2026-12",
  "days": [
    { "date": "2026-12-01", "count": 12 },
    { "date": "2026-12-16", "count": 5 }
  ],
  "totalCount": 17,
  "activeDays": 2,
  "currentStreak": 2
}
```

`days`는 날짜 오름차순이고, 푼 문제가 1개 이상인 날만 있습니다. `totalCount`는 그달 문항 수 합, `activeDays`는 그 날 수입니다. `currentStreak`는 오늘(KST)까지 이어진 연속 학습일입니다. 오늘 기록이 없고 어제 기록이 있으면 어제에서 끝나는 연속일입니다. 오늘과 어제 모두 없으면 0입니다. 요청한 달이 이번 달이 아니어도 연속일은 오늘 기준으로 계산합니다. UTC 16:00은 KST로 다음 날입니다.

## 기존 API에서 바뀐 점

| 항목 | 이전 | 지금 |
| --- | --- | --- |
| 코드 발송 문구 | 가입/재설정이 서로 다르고, 없는 이메일·이미 가입된 이메일을 구분 | 둘 다 같은 접수 문구. 아래 오류 참고 |
| 비밀번호 | 가입 6자 | 가입·변경·재설정 새 비밀번호는 8자. 로그인과 현재 비밀번호 입력은 6자 그대로(짧은 기존 비밀번호로 로그인 가능) |
| 채점 `selected` | 문자열 | 문자열 또는 문자열 배열. 없으면 `null` |
| 채점 `correctAnswer` | 문자열 | 문자열 배열. 예전 단일 정답은 원소 1개 |
| 문항 응답 | 정답 없음 | 그대로 정답 없음. `answerCount`(고를 개수)만 추가 |
| 관리자 저장·게시 | 임베딩 실패 시 `503`인데 내용은 이미 저장됨 | 저장·게시는 성공. `embeddingPending: true`면 추천 색인만 나중에 다시 시도 |
| 관리자 문항 `answer` | 문자열 | 문자열 또는 문자열 배열. 응답은 항상 배열 |
| 추천 | 방금 틀린 문항 자신이 다시 나올 수 있음 | 최근 24시간 안에 틀린 문항 id는 제외하고 비슷한 문항을 줌 |
| 약점 코멘트 | 같은 날이면 요약을 비교하지 않고 캐시 | 오늘 요약 해시가 같을 때만 재사용. 해시가 달라도 재생성은 하루 3회 |

### 코드 발송

`POST /auth/email/send-code` (가입), `POST /auth/password/send-reset-code` (재설정). 인증 없음. POST 성공은 `201`입니다.

요청:

```json
{ "email": "learner@example.com" }
```

성공 `201` (계정이 있든 없든 같은 문구. 보내야 할 때만 실제로 메일을 보냄):

```json
{
  "message": "입력한 이메일로 인증코드를 보냈습니다. 메일이 오지 않으면 이메일을 확인해 주세요.",
  "expiresInSeconds": 600
}
```

`NODE_ENV=development`이고 SMTP 발송에 실패했을 때만 `devCode`가 붙습니다. 보내지 않는 경우(이미 가입된 이메일로 가입 코드, 없는 이메일로 재설정 코드)에는 `devCode`가 없습니다.

같은 이메일 재발송은 120초입니다. 실제로 보내는 경우에만 `429`입니다.

```json
{ "message": "같은 이메일로는 120초에 한 번만 인증메일을 보낼 수 있습니다. 약 90초 후 다시 시도해 주세요.", "statusCode": 429 }
```

같은 IP 시간당 10통, KST 하루 20통. 시계는 MySQL `NOW(6)`이고 하루 경계는 KST 자정입니다. 보내지 않는 요청도 횟수에 포함됩니다.

```json
{ "message": "같은 네트워크에서 인증메일 요청이 너무 많습니다. 1시간 후 다시 시도해 주세요.", "statusCode": 429 }
```

```json
{ "message": "오늘 이 네트워크에서 보낼 수 있는 인증메일 횟수를 초과했습니다. 내일 다시 시도해 주세요.", "statusCode": 429 }
```

### 코드 확인·가입·재설정

`POST /auth/email/verify`, `POST /auth/password/verify-reset-code`

코드가 없거나, 틀리거나, 만료되었거나, 그 목적에 맞지 않으면(가입 코드인데 이미 계정이 있거나, 재설정인데 계정이 없으면) 같은 `401`입니다.

```json
{ "message": "인증코드가 올바르지 않거나 만료되었습니다.", "statusCode": 401 }
```

맞으면 `{ "verified": true }`.

`POST /auth/signup`에서 이미 가입됐거나 인증이 안 됐으면:

```json
{ "message": "요청을 진행할 수 없습니다. 이메일 인증을 확인해 주세요.", "statusCode": 401 }
```

`POST /auth/password-reset`에서 계정이 없거나 인증이 안 됐으면 같은 문구입니다.

비밀번호가 8자 미만이면 가입·변경(`newPassword`)·재설정 모두:

```json
{ "message": ["비밀번호는 8자 이상이어야 합니다."], "statusCode": 400 }
```

### 채점 `selected`와 `correctAnswer`

`POST /auth/me/workbook-attempts` (로그인)의 `answers[].selected`는 문자열 또는 문자열 배열입니다. `POST /public/quiz/grade`는 없습니다.

```json
{
  "workbookId": "665f0c2e4f0357637f122dcc",
  "mode": "workbook",
  "answers": [
    { "questionId": "665f0c2e4f0357637f122dcd", "selected": "파랑" },
    { "questionId": "665f0c2e4f0357637f122dce", "selected": ["파랑", "노랑"] }
  ]
}
```

`questionId`는 문항 Mongo `_id`입니다. 응답의 `results[].correctAnswer`는 항상 배열입니다. 고른 집합과 정답 집합이 같을 때만 `isCorrect: true`입니다. 순서와 중복은 무시하고, 공백은 앞뒤를 자릅니다. 대소문자는 구분합니다.

```json
{
  "total": 2,
  "correctCount": 1,
  "results": [
    {
      "questionId": "665f0c2e4f0357637f122dcd",
      "selected": "파랑",
      "correctAnswer": ["파랑"],
      "isCorrect": true,
      "explanation": "예시 해설"
    }
  ],
  "submissionId": "8c1a0b2e-0000-4000-8000-000000000001"
}
```

관리자 로그인 제출은 `submissionId: null`, `statsExcluded: true`이고 통계·복습 일정에 넣지 않습니다.

`mode`가 `exam`이면 문제집 "최초 제출 정답률"(`workbook_attempts`)에는 넣지 않습니다. 모의고사는 아래 전용 API를 쓰면 됩니다.

공개 문항 예:

```json
{
  "id": "665f0c2e4f0357637f122dcd",
  "questionId": "665f0c2e4f0357637f122dcc",
  "questionNumber": 1,
  "questionDescription": "연습용 표지 상자 색은?",
  "choices": ["파랑", "빨강", "없음"],
  "hint": "시드 예시입니다.",
  "difficulty": "하",
  "questionCategory": "시드",
  "answerCount": 1
}
```

`questionId`는 문제집 id, `id`는 문항 id입니다.

### 관리자 문항 저장·게시와 `embeddingPending`

`PATCH /admin/questions/:questionId` (게시 포함), `POST /admin/questions/:questionId/items`, `PATCH /admin/questions/:questionId/items/:itemId`.

저장이 끝나면 `embeddingPending`이 붙습니다. 초안은 색인을 하지 않아 `false`입니다. 공개 문제집인데 OpenAI 임베딩이 실패하면 내용은 저장된 채 `true`입니다. 게시는 OpenAI에 막히지 않습니다.

```json
{ "id": "665f0c2e4f0357637f122dcc", "status": "published", "embeddingPending": true }
```

문항 생성·수정은 `explanation`(최대 4000자)과 `answer`(문자열 또는 1~8개 문자열 배열)를 받아 저장합니다. 원소가 하나면 DB에는 기존처럼 문자열로 둡니다. 관리자 조회 응답의 `answer`는 항상 배열입니다.

임베딩이 없는 공개 문항을 다시 색인:

`POST /admin/embeddings/reindex` (관리자)

```json
{ "attempted": 12, "indexed": 10, "embeddingPending": 2 }
```

### 약점 코멘트

`GET /auth/me/weakness-comment` (로그인). 시도가 50회 미만이면 `ready: false`. 오늘 캐시의 입력 해시가 지금 요약과 같으면 OpenAI를 다시 호출하지 않습니다. 해시가 달라도 재생성은 하루 3회이고, 그 다음은 `regenerationLimited: true`와 함께 기존 코멘트를 돌려줍니다. 첫 생성은 재생성 횟수에 넣지 않습니다.

## 실전 모의고사

로그인. 같은 사용자의 같은 자격증에 진행 중인 세션이 있으면 새로 만들지 않고 그 세션을 돌려줍니다.

`POST /auth/me/exams`

```json
{ "certificationType": "SAA-C03" }
```

SAA-C03 기본은 65문항, 130분입니다. 다른 자격증 기본값은 서버의 `EXAM_PRESETS`를 따릅니다. 목록에 없는 코드는 65문항 130분입니다. 이 숫자와 시간은 이 서비스의 기본값이며 AWS 시험 규정 그 자체는 아닙니다. 공개 문항이 적으면 있는 만큼만 내려 주고 `questionCount`가 실제 수, `requestedCount`가 기본값입니다.

진행 중 응답에는 정답·해설이 없습니다.

```json
{
  "id": "8c1a0b2e-0000-4000-8000-000000000002",
  "certificationType": "SAA-C03",
  "status": "in_progress",
  "requestedCount": 65,
  "questionCount": 2,
  "durationMinutes": 130,
  "startedAt": "2026-12-16T00:00:00.000Z",
  "deadlineAt": "2026-12-16T02:10:00.000Z",
  "submittedAt": null,
  "timedOut": false,
  "correctCount": null,
  "totalCount": 2,
  "scaledScore": null,
  "questions": [
    {
      "id": "665f0c2e4f0357637f122dcd",
      "questionId": "665f0c2e4f0357637f122dcc",
      "questionNumber": 1,
      "questionDescription": "연습용 표지 상자 색은?",
      "choices": ["파랑", "빨강", "없음"],
      "hint": "시드 예시입니다.",
      "difficulty": "하",
      "questionCategory": "시드",
      "answerCount": 1
    }
  ]
}
```

공개 문항이 하나도 없으면 `400` `"이 자격증의 공개 문항이 없습니다."`

`GET /auth/me/exams`는 위 요약에서 `questions`를 뺀 목록입니다.

`GET /auth/me/exams/:examId`는 진행 중이면 문항(정답 없음), 제출 후면 `scoringNote`, `domainScores`, `results`(문항별 정오답·해설·`correctAnswer` 배열)를 포함합니다. 없으면 `404` `"모의고사를 찾을 수 없습니다."`

`POST /auth/me/exams/:examId/submit`

```json
{
  "answers": [
    { "questionId": "665f0c2e4f0357637f122dcd", "selected": "파랑" }
  ]
}
```

빠뜨린 문항은 미선택(`null`)으로 채점합니다. 세션에 없는 문항 id는 `400` `"이 모의고사에 없는 문항입니다."` 이미 제출했으면 `409` `"이미 제출한 모의고사입니다."` 마감 시각이 지나도 제출은 받고 `timedOut: true`입니다.

```json
{
  "id": "8c1a0b2e-0000-4000-8000-000000000002",
  "total": 2,
  "correctCount": 1,
  "accuracy": 50,
  "scaledScore": 500,
  "scaledScoreMax": 1000,
  "scoringNote": "1000점 환산은 정답 수 비율을 그대로 늘린 값이며, AWS 실제 시험의 채점 방식이나 합격 점수가 아닙니다.",
  "timedOut": false,
  "domainScores": [
    { "category": "시드", "total": 2, "correctCount": 1, "accuracy": 50 }
  ],
  "results": [],
  "statsExcluded": false
}
```

기록은 `question_attempts.mode = 'exam'`입니다. 문제집 최초 제출 정답률은 바꾸지 않습니다. 관리자가 제출하면 세션은 본인 상세에 남고, 문항 통계와 복습 일정에는 넣지 않습니다(`statsExcluded: true`).

## 간격 반복 복습

로그인 사용자의 일반 채점(문제집, 유형별 제출, 추천, 오늘의 문제, 모의고사, 복습 제출)이 문항 시도를 저장할 때 일정을 갱신합니다. 관리자 제출은 갱신하지 않습니다. 일정이 없는데 맞히면 일정을 만들지 않습니다. 틀리면 1일 뒤입니다. 그 다음 연속 정답은 3일, 7일, 14일, 30일입니다. 30일 단계에서 맞히면 졸업(`graduated: true`, 다음 시각 없음)입니다. 다시 틀리면 1일로 돌아갑니다. 간격은 지금 시각부터 24시간 단위입니다.

`GET /auth/me/reviews/summary`

```json
{ "dueToday": 3, "overdue": 1, "graduated": 4 }
```

`dueToday`는 오늘(KST) 끝까지 기한이 된 것(지난 기한 포함)입니다. `overdue`는 오늘 시작 전에 기한이 지난 것입니다.

`GET /auth/me/reviews/due?limit=20` (기본 20, 최대 50). 정답·해설 없음.

```json
[
  {
    "id": "665f0c2e4f0357637f122dcd",
    "questionId": "665f0c2e4f0357637f122dcc",
    "questionNumber": 1,
    "questionDescription": "연습용 표지 상자 색은?",
    "choices": ["파랑", "빨강", "없음"],
    "hint": "시드 예시입니다.",
    "difficulty": "하",
    "questionCategory": "시드",
    "answerCount": 1,
    "intervalDays": 1,
    "nextReviewAt": "2026-12-17T00:00:00.000Z"
  }
]
```

복습 제출은 기존 `POST /auth/me/workbook-attempts`에 그 문항들의 `answers`를 넣으면 됩니다. `mode`는 `review`처럼 구분해도 됩니다. `exam`만 문제집 최초 점수에서 빠집니다.

기존 오답으로 일정을 한 번 채우는 SQL은 `scripts/backfill-review-schedules.sql`입니다. 앱이 자동으로 실행하지 않습니다.

## 문항 신고

`POST /auth/me/question-reports` (로그인)

```json
{
  "questionId": "665f0c2e4f0357637f122dcd",
  "reason": "wrong_answer",
  "body": "정답 보기가 본문과 안 맞습니다.",
  "selected": "빨강"
}
```

`reason`: `wrong_answer`(정답 오류), `wrong_choices`(보기 오류), `wrong_explanation`(해설 오류), `typo`(오탈자), `other`(기타). `body`는 300자 이하. `selected`는 문자열, 문자열 배열, 또는 생략.

같은 사용자가 같은 문항을 KST 기준 하루에 한 번만 남길 수 있습니다. 두 번째는 `409` `"오늘 이미 이 문항을 신고했습니다."`

사유가 목록 밖이면 `400` `"신고 사유가 올바르지 않습니다."` 문항 id 형식이 아니면 `400` `"문항 id가 올바르지 않습니다."`

응답:

```json
{
  "id": 1,
  "userId": 5,
  "questionId": "665f0c2e4f0357637f122dcd",
  "reportDate": "2026-12-16",
  "reason": "wrong_answer",
  "body": "정답 보기가 본문과 안 맞습니다.",
  "selectedAnswer": "빨강",
  "status": "open",
  "kind": "user_report",
  "adminMemo": null,
  "createdAt": "2026-12-16T01:00:00.000Z"
}
```

`kind` 기본값은 `user_report`입니다. 나중에 AI가 만든 문항 검수 대기열을 같은 목록에 `kind`로 얹을 수 있게 둔 열이며, 그 대기열은 이번에 만들지 않았습니다.

관리자:

`GET /admin/question-reports?status=open` — `open`(미처리), `fixed`(수정함), `dismissed`(기각). `status`를 빼면 최근 200건.

`PATCH /admin/question-reports/:reportId`

```json
{ "status": "fixed", "adminMemo": "보기를 고쳤습니다." }
```

상태가 목록 밖이면 `400` `"신고 상태가 올바르지 않습니다."` 없으면 `404` `"신고를 찾을 수 없습니다."`

## 문항별 통계

`GET /admin/questions/:questionId/items`

각 문항에 `stats`가 붙습니다. 관리자 제출은 집계에서 뺍니다.

```json
{
  "id": "665f0c2e4f0357637f122dcd",
  "answer": ["파랑"],
  "explanation": "예시 해설",
  "stats": {
    "attemptCount": 40,
    "correctCount": 10,
    "accuracy": 25,
    "topWrongChoice": "빨강",
    "openReportCount": 2
  }
}
```

`accuracy`는 응시가 0이면 `null`입니다. `topWrongChoice`는 가장 많이 고른 오답이며, 복수 선택 오답은 배열일 수 있습니다.

필터: `?accuracy=low`는 정답률 40 이하, `?accuracy=high`는 90 이상. 필터가 있으면 응시 수가 `minAttempts`(기본 5) 미만인 문항은 빼니다. 예: `GET /admin/questions/:id/items?accuracy=low&minAttempts=10`

## 로컬 시드

`npm run seed`는 `src/scripts/seed.ts`에 연결됩니다. `NODE_ENV=development`가 아니면 실행을 거부합니다. 직접 적은 예시 두 문항(단일·복수)만 넣습니다.

## 운영 배포 시 주의

- `synchronize: true`가 그대로이므로 앱이 운영 DB에 처음 붙을 때 테이블·열이 생깁니다. 새 테이블: `exam_sessions`, `review_schedules`, `question_reports`, `user_oauth_accounts`(`users.id` CASCADE). 새 열: `question_attempts.mode`(NULL 허용), `user_weakness_comments.regenerationCount`(기본 0). `users.password`는 NULL을 허용합니다. 기존 비밀번호 행은 그대로입니다. Mongo `question_items.answer`는 문자열과 배열을 같이 읽습니다. 원소 하나짜리는 계속 문자열로 저장합니다.
- `scripts/backfill-review-schedules.sql`과 기존 `scripts/backfill-submission-id.sql`은 수동입니다. 배포 워크플로가 실행하지 않습니다. 복습 일정을 과거 오답으로 채우고 싶을 때만 운영에서 직접 실행하세요.
- 프론트와 같이 배포해야 합니다. 비밀번호 최소 길이가 8자가 되고, 채점 응답의 `correctAnswer`가 배열이 되며, 문항 응답에 `answerCount`가 생기고, 관리자 저장 응답에 `embeddingPending`이 생기고, 코드 발송 문구가 바뀝니다. 문항 조회와 채점은 로그인이 필요하고 `POST /public/quiz/grade`는 없습니다. 프론트가 비로그인 채점이나 토큰 없는 문항 조회를 그대로 두면 풀이 화면이 401이 됩니다.
- `main` 푸시가 운영 배포입니다. 이 변경은 `dev`에만 올라가 있으며, 운영 반영은 `main`으로 합칠 때 프론트 변경과 맞춰야 합니다.
- 임베딩 재색인(`POST /admin/embeddings/reindex`)은 자동 주기가 아닙니다. 공개 문항이 많은데 키가 있을 때 호출하면 OpenAI 사용량이 늘어납니다.
- 소셜 로그인에 필요한 환경 변수: `FRONTEND_URL`(개발 기본값 `http://localhost:3000`), `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `KAKAO_CLIENT_ID`, `KAKAO_CLIENT_SECRET`(선택), `KAKAO_REDIRECT_URI`. 비어 있으면 그 제공자만 꺼지고 앱은 기동합니다. 리다이렉트 URI는 제공자 콘솔과 같아야 하며, 예시는 `http://localhost:3001/auth/oauth/google/callback`와 `http://localhost:3001/auth/oauth/kakao/callback`입니다. 교환 코드는 메모리에만 있으므로 인스턴스를 늘리기 전에 저장소를 공유하는 방식이 필요합니다. 프론트는 `/auth/oauth/callback`에서 `code`를 `POST /auth/oauth/exchange`로 바꿔야 합니다.
