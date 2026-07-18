# 제출용 요약

## 핵심 기능·시연 포인트

- 사용자가 `언제 얼마나 사야 할지 / 언제 팔아야 할지 / 다 모르겠다` 중 현재 고민을 고르고 포트폴리오를 입력한다.
- 포트폴리오와 Yahoo Finance 공개 시세, Google News 최근 한국어 기사를 함께 분석해 선택별 타이밍과 오늘 할 일을 보여준다.
- 선택별 결론과 오늘 할 일을 즉시 보여준 뒤, OpenAI가 계좌·가격·최근 기사 근거를 짧게 보강하는 흐름을 시연한다.

## 사용 도구 + 데이터 출처

- OpenAI Responses API (`gpt-5.6-luna`) — 포트폴리오·시세·뉴스 근거의 짧은 구조화 해석
- Yahoo Finance 공개 Chart API — 종목 가격·변동폭·시계열
- Google News 공개 RSS — 최근 7일 기사 제목·출처·원문 링크
- Cloudflare Pages + Pages Functions — 웹앱 배포, 서버 API 실행, OpenAI API 키 Secret 관리
