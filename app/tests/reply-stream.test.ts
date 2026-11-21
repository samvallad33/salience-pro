import {describe,expect,it} from 'vitest';
import {extractReplyPrefix} from '../src/lib/web/reply-stream';

describe('first-property JSON reply previews',()=>{
 it.each(['','{','{\n','{"repl','{"reply"','{"reply":','{"reply": '])('withholds unfinished structure (%j)',text=>{
  expect(extractReplyPrefix(text)).toBe('');
 });
 it('shows the actual incremental reply and stops before all metadata',()=>{
  expect(extractReplyPrefix('{"reply":"Hi Mia')).toBe('Hi Mia');
  expect(extractReplyPrefix('{"reply":"Hi Mia","memory":"PRIVATE","reasoning":"INTERNAL"}')).toBe('Hi Mia');
 });
 it('allows JSON whitespace and a genuinely escaped reply key',()=>{
  expect(extractReplyPrefix(' \r\n{\t"repl\\u0079" \n : "Hello"')).toBe('Hello');
 });
 it.each([
  '{"memory":"PRIVATE","reply":"Not first"}',
  '{"reasoning":{"reply":"INTERNAL"},"reply":"Later"}',
  '{"meta":"escaped \\"reply\\": \\"PRIVATE\\"","reply":"Later"}',
  '[{"reply":"Inside array"}]',
  'Thinking first... {"reply":"Later"}',
  '```json\n{"reply":"Fenced"}',
  '{"reply":{"reply":"Nested"}}',
  '{"reply":["Array"]}',
  '{"reply":123}',
 ])('never searches nested values, other fields or non-JSON prefixes (%j)',text=>{
  expect(extractReplyPrefix(text)).toBe('');
 });
 it('decodes every standard JSON escape without treating escaped quotes as field boundaries',()=>{
  const value='Say "reply": \\ /\b\f\n\r\t done';
  expect(extractReplyPrefix('{"reply":'+JSON.stringify(value)+',"memory":"PRIVATE"}')).toBe(value);
 });
 it('withholds partial unicode escapes and emits only complete characters',()=>{
  for(const suffix of ['\\','\\u','\\u0','\\u00','\\u00e'])expect(extractReplyPrefix('{"reply":"caf'+suffix)).toBe('caf');
  expect(extractReplyPrefix('{"reply":"caf\\u00e9')).toBe('café');
 });
 it('withholds a high surrogate until the whole escaped pair arrives',()=>{
  for(const suffix of ['\\ud83d','\\ud83d\\','\\ud83d\\u','\\ud83d\\ude','\\ud83d\\ude0'])expect(extractReplyPrefix('{"reply":"Hi '+suffix)).toBe('Hi ');
  expect(extractReplyPrefix('{"reply":"Hi \\ud83d\\ude0a')).toBe('Hi 😊');
 });
 it('handles raw surrogate pairs split by transport and mixed raw/escaped pairs',()=>{
  expect(extractReplyPrefix('{"reply":"Hi '+String.fromCharCode(0xd83d))).toBe('Hi ');
  expect(extractReplyPrefix('{"reply":"Hi '+String.fromCharCode(0xd83d)+'\\ude0a')).toBe('Hi 😊');
  expect(extractReplyPrefix('{"reply":"Hi \\ud83d'+String.fromCharCode(0xde0a))).toBe('Hi 😊');
 });
 it.each(['\\q','\\u00xz','\n','\\ud83dX','\\ude0a','\\ud83d"'])('stops at the safe prefix on malformed content (%j)',suffix=>{
  expect(extractReplyPrefix('{"reply":"Safe'+suffix+' , "reply":"PRIVATE"')).toBe('Safe');
 });
 it('never emits half a codepoint for every split position in a real UTF-8-style reply',()=>{
  const value='Mia said “café” 😊.\nI remember the blue star map.';
  const json=JSON.stringify({reply:value,memory:'PRIVATE',came_back:[]});
  for(let split=0;split<=json.length;split++){
   const preview=extractReplyPrefix(json.slice(0,split));
   expect(value.startsWith(preview)).toBe(true);
   const last=preview.charCodeAt(preview.length-1);expect(last>=0xd800&&last<=0xdbff).toBe(false);
  }
  expect(extractReplyPrefix(json)).toBe(value);
 });
});
