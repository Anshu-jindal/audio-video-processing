import { UploadCloud } from 'lucide-react';
import { useRef, useState, type DragEvent } from 'react';

import { Button } from '@/components/ui/button';
import { cn } from '@/utils/cn';
import { formatBytes } from '@/utils/format';
import { useUploads } from './upload-queue-context';

export function UploadDropzone() {
  const { addFiles, limits } = useUploads();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);

  const accept = limits.extensions.map((extension) => `.${extension}`).join(',');

  const handleFiles = (fileList: FileList | null) => {
    if (fileList?.length) addFiles(Array.from(fileList));
  };

  // A depth counter avoids flicker when dragging over child elements.
  const onDragEnter = (event: DragEvent) => {
    event.preventDefault();
    dragDepth.current += 1;
    setDragging(true);
  };

  const onDragLeave = (event: DragEvent) => {
    event.preventDefault();
    dragDepth.current -= 1;
    if (dragDepth.current <= 0) setDragging(false);
  };

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    handleFiles(event.dataTransfer.files);
  };

  return (
    <div
      onDragEnter={onDragEnter}
      onDragOver={(event) => event.preventDefault()}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      className={cn(
        'relative flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-10 text-center transition-colors duration-150',
        dragging
          ? 'border-accent bg-accent-soft'
          : 'border-border-strong bg-surface hover:border-accent/60',
      )}
    >
      <div
        className={cn(
          'mb-4 flex size-12 items-center justify-center rounded-full transition-colors',
          dragging ? 'bg-accent text-accent-fg' : 'bg-accent-soft text-accent',
        )}
      >
        <UploadCloud className="size-6" />
      </div>

      <p className="text-[15px] font-semibold text-fg">
        {dragging ? 'Drop to upload' : 'Drag & drop audio or video files'}
      </p>
      <p className="mt-1 text-[13px] text-fg-muted">
        MP3, WAV, AAC, FLAC, MP4, MOV, MKV, AVI and more · up to {formatBytes(limits.maxBytes, 0)}{' '}
        each
      </p>

      <Button variant="primary" className="mt-5" onClick={() => inputRef.current?.click()}>
        Browse files
      </Button>

      <input
        ref={inputRef}
        type="file"
        multiple
        accept={accept}
        className="sr-only"
        aria-label="Choose media files to upload"
        onChange={(event) => {
          handleFiles(event.target.files);
          event.target.value = '';
        }}
      />
    </div>
  );
}
