# KakaoPay AX — AI 주식 타이밍 동반자

초보 투자자가 종목 화면에서 매수·매도를 고민할 때 포트폴리오, 공개 시세, 최근 뉴스 헤드라인을 함께 분석해 `매수 우선 / 매도 우선 / 관망`과 근거를 보여주는 모바일 웹앱입니다.

## 서비스 흐름

1. `언제·얼마나 살지 / 언제 팔지 / 다 모르겠다` 중 고민 선택
2. 보유 수량, 평균단가, 종목 비중, 가용 현금 확인
3. Yahoo Finance 공개 시세·뉴스와 포트폴리오를 OpenAI가 함께 분석
4. 타이밍 결론, 근거 시각화, 일관된 3단계 실행안 제공

## 구조

- `prototype/`: 모바일 프론트엔드와 로컬 Python 데모 서버
- `worker/`: Cloudflare Workers용 실제 API
- `wrangler.jsonc`: 정적 자산과 API를 함께 배포하는 설정
- `evidence/`, `briefs/`: 제품 근거와 설계 문서

Cloudflare 배포에서는 `/api/*`만 Worker가 처리하고, 나머지 파일은 Static Assets로 제공합니다.

## 로컬 실행

```powershell
npm install
npm run dev
```

OpenAI까지 로컬에서 확인하려면 `.env.example`을 `.dev.vars`로 복사하고 값을 입력합니다. `.dev.vars`는 Git에 포함되지 않습니다.

```text
OPENAI_API_KEY=실제_키
OPENAI_MODEL=gpt-5-mini
```

키가 없으면 서비스는 결정론적 포트폴리오 분석 모드로 동작합니다.

## 검증

```powershell
npm run check
npx wrangler deploy --dry-run
```

## Cloudflare 정식 배포

자세한 순서는 [CLOUDFLARE-DEPLOY.md](./CLOUDFLARE-DEPLOY.md)를 참고하세요.

중요: `OPENAI_API_KEY`를 GitHub 코드, `wrangler.jsonc`, `.env.example`, 스크린샷 또는 로그에 입력하지 마세요.

## 데이터 경계

- Yahoo Finance 공개 데이터는 지연·정정될 수 있습니다.
- 뉴스는 제목·출처·원문 링크만 사용하며 가격 영향을 확정하지 않습니다.
- 실제 계좌·실시간 호가·주문 API는 아직 연결하지 않습니다.
- AI 리포트는 참고 자료이며 수익이나 체결을 보장하지 않습니다.
