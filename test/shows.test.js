import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bedtime, bingeFact, clock, factText, findShows, finish, homeHtml, paceForSunday, readClock, readHash, span, startAt, tonight,
} from '../site/shows.js';

const show = (id, name, seasons, also = []) => ({ id, name, also, slug: `s${id}`, seasons: seasons.map((minutes, i) => ({ n: i + 1, minutes })) });
const data = {
  weekStart: '2026-12-27',
  shows: { 1: show(1, '<b>긴 것', [Array(16).fill(60)], ['Long']), 2: show(2, '짧은 것', [Array(8).fill(50), [50]]) },
  categories: [{ key: 'k', name: '드라마', questions: [
    { slug: 'q1', text: '힐링 드라마 추천해 줘', models: 6, told: 0, picks: [{ id: 1, count: 2 }] },
    { slug: 'q2', text: '밤새 정주행할 드라마', models: 6, told: 1, picks: [{ id: 1, count: 3 }, { id: 2, count: 1 }] },
  ] }],
};

test('몇 편을 보면 몇 시에 끝나고 얼마나 남는지 셈한다', () => {
  const base = { minutes: [60, 70, 80], from: 1, wake: 420, cut: null };
  assert.deepEqual(tonight({ ...base, count: 2, start: 1380 }), { end: 1530, watched: 150, left: 330 });
  assert.equal(tonight({ ...base, count: 0, start: 60 }).left, 360);
  assert.equal(tonight({ ...base, count: 2, start: 360 }).left, -90);
  assert.equal(tonight({ ...base, count: 2, start: 1380, cut: 50 }).watched, 100);
});

test('시각을 읽고 쓴다', () => {
  assert.equal(clock(1530), '01:30');
  assert.equal(span(850), '14시간 10분');
  assert.equal(span(0), '0분');
  assert.equal(readClock('07:30'), 450);
  assert.equal(readClock('25:00'), null);
  assert.equal(startAt(new Date('2026-12-29T14:00:00')), 1380);
  assert.equal(startAt(new Date('2026-12-30T01:10:00')), 70);
});

test('끝나는 날과 일요일까지 필요한 편수', () => {
  const today = new Date('2026-12-29T12:00:00'); // 화요일
  const plan = finish({ minutes: Array(16).fill(60), from: 1, pace: 2, today });
  assert.equal(plan.days, 8);
  assert.equal(plan.date.getDate(), 5);
  assert.deepEqual(paceForSunday(15, today), { days: 6, pace: 3 });
});

test('밤새 정주행 질문에서 정말 하룻밤에 끝나는 작품을 센다', () => {
  const fact = bingeFact(data);
  assert.equal(fact.question.slug, 'q2');
  assert.deepEqual([fact.asked, fact.done, fact.answers, fact.told], [2, 1, 12, 1]);
  assert.match(factText(fact), /2편 중 1편은, 하룻밤 8시간으로는 다 못 봐요/);
  assert.equal(factText(null), '');
});

test('찾기, 주소, 첫 HTML', () => {
  assert.equal(findShows(data, 'long')[0].id, 1);
  assert.deepEqual(readHash('#d=2&s=2&p=3&w=1', data), { show: data.shows[2], season: 2, pace: 3, friend: true });
  assert.equal(readHash('#d=99', data), null);
  assert.equal(readHash('#d=2&p=-4', data).pace, null);
  assert.ok(!homeHtml(data).includes('<b>긴'));
});

test('알림은 다 보는 시각에 맞춘다. 자정을 넘으면 다음 날이다', () => {
  const file = bedtime({ show: data.shows[2], season: 1, to: 3, end: 1530, now: new Date('2026-12-29T23:00:00'), url: 'https://x' });
  assert.match(file, /DTSTART:20261230T013000/);
  assert.match(file, /짧은 것 시즌 1 3화 끝/);
});
