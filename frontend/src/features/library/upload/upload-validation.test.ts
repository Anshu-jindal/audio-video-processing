import { describe, expect, it } from 'vitest';

import { fileExtension, validateFile } from './upload-validation';

const limits = { extensions: ['mp3', 'mp4'], maxBytes: 1_000 };
const file = (name: string, size: number) => new File([new Uint8Array(size)], name);

describe('validateFile', () => {
  it('accepts supported files within the size limit', () => {
    expect(validateFile(file('talk.MP3', 500), limits)).toBeNull();
  });

  it('rejects unsupported extensions', () => {
    expect(validateFile(file('notes.txt', 10), limits)).toBe('".txt" files aren\'t supported');
    expect(validateFile(file('noextension', 10), limits)).toBe('".?" files aren\'t supported');
  });

  it('rejects empty and oversized files', () => {
    expect(validateFile(file('a.mp3', 0), limits)).toBe('This file is empty');
    expect(validateFile(file('a.mp4', 2_000), limits)).toMatch(/larger than/);
  });

  it('extracts lower-cased extensions', () => {
    expect(fileExtension('Archive.Final.MKV')).toBe('mkv');
    expect(fileExtension('.bashrc')).toBe('');
  });
});
