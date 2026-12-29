import test from 'node:test';
import assert from 'node:assert/strict';
import { findings, quizRounds, shareText, weeklyReminder } from '../site/quiz.js';

const picks = (...counts) => counts.map((count, i) => ({ id: `p${i}`, name: `이름${i}`, count }));
const data = {
  weekStart: '2026-12-27',
  categories: [
    { key: 'a', name: '가', models: 6, brands: [{ id: 'p0', rank: 1, agree: 3 }], questions: [
      { slug: 'clear', text: '하나로 모임', models: 6, picks: picks(5, 3, 2, 1) },
      { slug: 'split', text: '갈림', models: 6, picks: picks(3, 3, 2) },
    ] },
    { key: 'b', name: '나', models: 6, brands: [{ id: 'p0', rank: 1, agree: 4 }], questions: [
      { slug: 'other', text: '다른 분야', models: 6, picks: picks(4, 2, 1) },
    ] },
  ],
};

test('절반을 넘긴 이름이 없는 질문과, 1위를 절반 이하만 추천하는 분야를 센다', () => {
  const found = findings(data);
  assert.equal(found.total, 3);
  assert.deepEqual(found.split.map((q) => q.slug), ['split']);
  assert.deepEqual(found.weak.map((w) => w.key), ['a']);
});

test('1등이 정해진 질문만, 분야마다 하나씩, 매번 같은 순서로 낸다', () => {
  const rounds = quizRounds(data);
  assert.deepEqual(rounds.map((r) => r.slug).sort(), ['clear', 'other']);
  assert.ok(rounds.every((r) => r.options.some((o) => o.id === r.top) && r.options.length <= 4));
  assert.deepEqual(quizRounds(data), rounds);
});

test('알림 일정은 다음 월요일부터 매주 반복된다', () => {
  const file = weeklyReminder('https://x.example/', new Date(2026, 11, 29, 12));
  assert.match(file, /DTSTART:20270104T090000/);
  assert.match(file, /RRULE:FREQ=WEEKLY;BYDAY=MO/);
});

test('친구가 보낸 문제를 먼저 내고, 결과 글에는 답이 드러나지 않는다', () => {
  assert.equal(quizRounds(data, 5, 'other')[0].slug, 'other');
  assert.equal(quizRounds(data, 5, 'clear')[0].slug, 'clear');
  assert.equal(shareText(6, [{ hit: true, top: '비밀' }, { hit: false }], 'https://x.example/'), 'AI 6개가 가장 많이 추천한 건? ●○ 2문제 중 1개\nhttps://x.example/');
});
