# 카카오페이증권 본선용 공개 근거 코퍼스

2026-07-17에 수집·검증한 카카오페이증권 전용 근거 묶음이다. 내일 현장 요구사항과 연결할 때 빠르게 검색하기 위한 자료이며, 제품 방향을 미리 확정하기 위한 자료가 아니다.

## 규모

- 전체: 367건
- 카카오페이증권 공식 홈페이지: 51건
- 금융위원회·국가법령정보센터·금융투자협회: 11건
- 카카오페이증권 인터뷰 타임스탬프: 12건
- Google Play·Apple App Store 증권 맥락 공개 리뷰: 293건
  - 1~3점 문제 신호: 253건
  - 4~5점 기대·긍정 신호: 40건

세부 수치와 SHA-256은 `corpus/index.json`에 있다.

## 핵심 파일

- `corpus/evidence.jsonl`: AI와 코드가 사용하는 원본 레코드
- `corpus/evidence.csv`: Excel에서 열 수 있는 UTF-8 BOM CSV
- `corpus/index.json`: 수량, 출처, 태그, 해시, 해석 규칙
- `PAIN-POINT-MAP.md`: 리뷰 신호 태그와 내일 사용 순서
- `raw-store-20260717/kakaopay-securities.json`: 2026-07-17 양대 스토어 수집본
- `raw-official-20260717/`: 공식 페이지·문서 접근 당시 snapshot

## 검색

```powershell
.\scripts\search-evidence.ps1 -Query "초보 투자자 매수 매도 설명" -Limit 12
.\scripts\search-evidence.ps1 -Query "주문 오류 비상주문" -Tier 1
.\scripts\search-evidence.ps1 -Query "정보 부족" -Tag information_explanation -Json
```

## 근거 등급

- Tier 1: 카카오페이증권 공식 페이지 또는 공공·규제기관
- Tier 2: 조코딩 AX 파트너스의 카카오페이증권 공식 인터뷰
- Tier 3: 공개 앱스토어 리뷰 자기보고 신호

## 해석 제한

- 리뷰는 실제 장애·원인·빈도·전체 고객 비율·손실·회사 귀책을 입증하지 않는다.
- 같은 사건에 여러 리뷰가 달렸을 수 있으므로 리뷰 수를 장애 횟수로 해석하지 않는다.
- 카카오페이 앱은 결제·송금 등 다른 서비스도 포함하므로 증권 맥락이 있는 리뷰만 수록했다.
- 인터뷰는 서비스 방향과 심사 관점을 보여주지만 본선 당일 상세 요구사항을 대신하지 않는다.
- 규제 자료는 제품의 안전 경계를 잡는 참고 자료이며 법률 자문이 아니다.
- 공식 페이지도 변경될 수 있으므로 실제 서비스 적용 전 최신 원문과 준법 검토가 필요하다.

## 재생성

온라인에서 공식 snapshot을 새로 받고 코퍼스를 다시 만든다.

```powershell
python .\tools\build_evidence_corpus.py
```

기존 snapshot만 사용해 오프라인에서 다시 만든다.

```powershell
python .\tools\build_evidence_corpus.py --offline
```
