# Cloudflare Pages에서 OpenAI API 연결

운영 주소: https://kakaopay-ax.pages.dev/

## 가장 빠른 설정

1. Cloudflare 대시보드에서 **Workers & Pages → kakaopay-ax**를 엽니다.
2. **Settings → Variables and Secrets**로 이동합니다.
3. Production 환경에 **새 변수**를 추가합니다. 기존 `OPENAI_MODEL`을 수정하지 않습니다.
4. 이름은 `OPENAI_API_KEY`로 입력하고 값 입력창에 본인의 OpenAI API 키를 붙여넣습니다.
5. Pages에서는 Secret 타입 드롭다운 대신 **Encrypt** 버튼/토글을 켠 뒤 저장합니다.
6. 필요하면 **Deployments → Retry deployment**로 최신 `main`을 다시 배포합니다.
7. https://kakaopay-ax.pages.dev/api/health 에서 `aiMode: true`와 `aiModel: "gpt-5.6-terra"`를 확인합니다.

키를 명령어나 GitHub 파일에 적지 마세요. 채팅에도 붙여넣지 않습니다.

## Encrypt가 보이지 않거나 선택되지 않을 때

현재 프로젝트는 Worker가 아니라 Pages 프로젝트이므로 Pages 전용 명령을 사용합니다.

```powershell
cd "C:\Users\letgo\Documents\인재전쟁\kakaopay-AX-deploy"
npx wrangler login
npx wrangler pages secret put OPENAI_API_KEY --project-name kakaopay-ax
```

마지막 명령이 값을 요청할 때만 OpenAI API 키를 붙여넣습니다. 명령어 뒤에 키 값을 직접 적지 않습니다. 완료 후 Cloudflare의 최신 Production 배포를 다시 실행합니다.

## Pages 빌드 설정

- Production branch: `main`
- Root directory: `/`
- Build command: 비워두기
- Build output directory: `prototype`

`wrangler.jsonc`가 동일한 설정을 저장하고 있으며, `prototype/_worker.js`가 `/api/*` 요청을 서버에서 처리합니다.

## 실제 AI 동작 확인

1. 운영 페이지를 강력 새로고침합니다.
2. 고민 항목과 포트폴리오를 입력합니다.
3. 리포트 생성 후 응답의 AI 모드 표시를 확인합니다.
4. `/api/health`가 `aiMode: true`이면 Cloudflare에 Secret이 연결된 상태입니다.

키가 없거나 OpenAI 호출이 실패하면 서비스가 중단되지 않고 규칙 기반 분석으로 전환됩니다.

## 보안 구조

- 브라우저는 OpenAI로 직접 요청하지 않고 같은 도메인의 `/api/companion`만 호출합니다.
- 서버는 `env.OPENAI_API_KEY`로만 키를 읽습니다.
- `.env`, `.dev.vars`, `.wrangler`는 Git에서 제외됩니다.
- OpenAI 요청은 서버에서 `store: false`로 전송됩니다.
