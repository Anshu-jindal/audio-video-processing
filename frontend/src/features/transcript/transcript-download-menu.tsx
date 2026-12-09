import { Download, FileCode2, FileText, Subtitles } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { DropdownMenu } from '@/components/ui/dropdown-menu';
import type { Media } from '@/lib/api/types';

/** Export links are pre-signed by the API (per-file, read-only token), so plain <a> works. */
export function TranscriptDownloadMenu({
  links,
  disabled,
}: {
  links: Media['links']['transcript'];
  disabled?: boolean;
}) {
  return (
    <DropdownMenu
      label="Download transcript"
      trigger={({ toggle, open }) => (
        <Button
          size="sm"
          onClick={toggle}
          disabled={disabled}
          aria-haspopup="menu"
          aria-expanded={open}
          leadingIcon={<Download className="size-3.5" />}
        >
          Export
        </Button>
      )}
      items={[
        {
          key: 'srt',
          label: 'Subtitles (.srt)',
          icon: <Subtitles className="size-4" />,
          href: links.srt,
          download: true,
        },
        {
          key: 'vtt',
          label: 'WebVTT (.vtt)',
          icon: <FileCode2 className="size-4" />,
          href: links.vtt,
          download: true,
        },
        {
          key: 'txt',
          label: 'Plain text (.txt)',
          icon: <FileText className="size-4" />,
          href: links.txt,
          download: true,
        },
      ]}
    />
  );
}
