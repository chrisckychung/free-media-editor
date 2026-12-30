# 방구석 AI 이미지·영상 편집툴

설치와 회원가입 없이 브라우저에서 쓰는 무료 이미지·영상 편집 웹앱입니다.
사진과 영상은 서버로 보내지 않고 쓰는 기기 안에서만 처리합니다.

열기: https://chrisckychung.github.io/free-media-editor/

- 이미지: 크기 맞추기, 가리기, 배경 지우기(투명·단색·증명사진 크기), 화살표·번호, 전후 비교, 콜라주, 썸네일, 워터마크, 길게 나누기, 촬영 정보 지우기, 파일 이름 바꾸기
- 영상: 자르기, 움짤 만들기, 장면을 사진으로, 용량 줄이기, 속도·소리, 화면 자르기, 가리기, 글자 넣기

## 개발

`npm ci` → `npm run build` → `node scripts/test.mjs`(크롬과 ffmpeg, test-out의 시험 파일 필요)

main에는 소스, gh-pages에는 빌드한 dist 내용이 있습니다. 새 버전을 낼 때 package.json과 index.html의 버전을 함께 올립니다.
자체 코드는 공개 라이선스를 부여하지 않았습니다. 오픈소스 고지는 THIRD_PARTY.txt에 있습니다.
