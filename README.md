# 상간 로테리아 (sanggan-Lotteria)

치지직 채팅 기반 핀볼 추첨 프로그램입니다.

## 다운로드 (Windows)
[Releases](../../releases) 에서 `SangganLotteria-x.x.x.exe` 를 받아 더블클릭하면 실행됩니다. (설치 불필요)

## 개발용 실행
```bash
npm install
npm run dev
```

## 새 버전 배포
`package.json` 의 `version` 을 올린 뒤 같은 이름의 태그를 푸시하면 GitHub Actions 가 exe 를 만들어 Releases 에 올립니다.
```bash
git tag v1.0.1 && git push origin v1.0.1
```
