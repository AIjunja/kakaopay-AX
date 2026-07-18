# KakaoPay AX — AI 주식 타이밍 동반자

종목은 골랐지만 언제·얼마나 사고팔지 막막한 초보 투자자를 위한 모바일 웹앱입니다. 사용자의 고민과 포트폴리오, 공개 시세, 최근 뉴스를 함께 분석해 `매수 우선 / 매도 우선 / 관망` 중 현재 타이밍과 단계별 실행안을 근거와 함께 보여줍니다.

운영 데모: https://kakaopay-ax.pages.dev/?coach=1

## 핵심 기능·시연 포인트

- `언제 얼마나 사야 할지 / 언제 팔아야 할지 / 다 모르겠다` 중 고민을 선택하고, 보유 수량·평균단가·종목 비중·가용 현금을 입력합니다.
- Yahoo Finance 공개 시세와 Google News 최근 한국어 기사를 포트폴리오와 결합해 현재 타이밍과 판단 근거를 보여줍니다.
- 결과 첫 화면에서 오늘 할 일과 다시 볼 조건을 먼저 보여주고, 계좌·가격·최근 기사 근거 3개를 짧게 설명합니다. API 장애 시에도 규칙 기반 결론을 즉시 표시합니다.

## 사용 도구 + 데이터 출처

- OpenAI Responses API (`gpt-5.6-luna`) — 서버가 계산한 선택별 결론에 계좌·시세·기사 해석을 짧게 보강
- Yahoo Finance 공개 Chart API — 종목 가격, 변동폭, 시계열
- Google News 공개 RSS — 최근 7일 기사 제목·출처·원문 링크
- Cloudflare Pages + Pages Functions — 모바일 웹 배포, 서버 API 프록시, OpenAI API 키 비밀 저장

## 구조

- `prototype/`: 모바일 프론트엔드와 Pages Advanced Mode 진입점
- `worker/`: 시세·뉴스·OpenAI 리포트 API
- `wrangler.jsonc`: Cloudflare Pages 배포 설정
- `evidence/`, `briefs/`: 제품 근거와 설계 문서

## 로컬 실행

```powershell
npm install
npm run dev
```

키가 없으면 결정론적 포트폴리오 분석 모드로 동작합니다. 로컬 AI 모드가 필요할 때만 `.dev.vars`에 키를 넣고, 해당 파일은 절대 커밋하지 않습니다.

```text
OPENAI_API_KEY=본인의_실제_키
```

## 검증

```powershell
npm run check
npx wrangler pages functions build
```

Cloudflare Secret 설정은 [CLOUDFLARE-DEPLOY.md](./CLOUDFLARE-DEPLOY.md)를 참고하세요.

중요: `OPENAI_API_KEY`를 GitHub 코드, 설정 파일, 스크린샷, 채팅 또는 제출 로그에 입력하지 마세요.

## 데이터 경계

- Yahoo Finance 공개 데이터는 지연·오류·정정될 수 있습니다.
- 뉴스 제목만으로 가격 변동의 원인을 확정하지 않습니다.
- 실제 계좌·실시간 호가·주문 API는 연결하지 않습니다.
- AI 리포트는 참고 자료이며 수익이나 체결을 보장하지 않습니다.
