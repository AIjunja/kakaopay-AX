# 제출용 요약

## 핵심 기능·시연 포인트

- 사용자가 `언제 얼마나 사야 할지 / 언제 팔아야 할지 / 다 모르겠다` 중 현재 고민을 고르고 포트폴리오를 입력한다.
- 포트폴리오와 Yahoo Finance 공개 시세·당일 변동·뉴스를 함께 분석해 `매수 우선 / 매도 우선 / 관망` 타이밍과 근거를 시각화한다.
- OpenAI가 결론·이유·위험 신호·3단계 실행안을 쉬운 말로 정리하며, API 장애 시 규칙 기반 분석으로 자동 전환되는 흐름을 시연한다.

## 사용 도구 + 데이터 출처

- OpenAI Responses API (`gpt-5.6-terra`) — 포트폴리오·시세·뉴스 기반 구조화 리포트 생성
- Yahoo Finance 공개 Chart/Search API — 종목 가격·변동폭·시계열 및 뉴스 제목·출처·원문 링크
- Cloudflare Pages + Pages Functions — 웹앱 배포, 서버 API 실행, OpenAI API 키 Secret 관리
