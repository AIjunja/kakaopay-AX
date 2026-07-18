# Cloudflare 배포와 OpenAI Secret 설정

## 방법 A — Cloudflare 대시보드에서 GitHub 자동 배포

1. Cloudflare 대시보드의 **Workers & Pages**로 이동합니다.
2. **Create application → Import a repository**를 선택합니다.
3. GitHub 저장소 `AIjunja/kakaopay-AX`를 연결합니다.
4. 프로젝트 이름은 `kakaopay-ax`로 설정합니다.
5. Build command는 `npm install`, Deploy command는 `npm run deploy`로 설정합니다.
6. Production branch는 `main`, Root directory는 `/`로 설정하고 첫 배포를 실행합니다.
7. 생성된 Worker의 **Settings → Variables and Secrets → Add**로 이동합니다.
8. Type을 **Secret**으로 선택하고 이름을 `OPENAI_API_KEY`로 입력한 뒤 실제 키를 붙여넣습니다.
9. 일반 변수 `OPENAI_MODEL=gpt-5-mini`는 이미 `wrangler.jsonc`에 설정되어 있습니다.
10. Deploy를 다시 실행합니다.

정상 연결 후 `/api/health` 응답에서 `aiMode: true`가 표시됩니다.

## 방법 B — Wrangler CLI

```powershell
npm install
npx wrangler login
npx wrangler deploy
npx wrangler secret put OPENAI_API_KEY
```

마지막 명령이 입력을 요청할 때만 실제 키를 붙여넣습니다. 터미널 명령줄 인자나 파일에는 키를 쓰지 않습니다.

확인:

```powershell
curl https://배포주소/api/health
```

## GitHub Actions를 사용할 경우

GitHub 저장소 Secret에는 Cloudflare 배포용 `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`만 저장합니다. `OPENAI_API_KEY`는 Cloudflare Worker Secret에만 저장하는 편이 안전합니다.

## 키가 노출되지 않는 이유

- Worker 코드는 `env.OPENAI_API_KEY`로만 키를 읽습니다.
- `.env`, `.dev.vars`, `.wrangler`는 `.gitignore`에 포함됩니다.
- 브라우저는 OpenAI에 직접 요청하지 않고 같은 도메인의 `/api/companion`만 호출합니다.
- Cloudflare Secret 값은 설정 후 대시보드와 Wrangler 출력에서 평문으로 다시 보이지 않습니다.
