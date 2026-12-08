import { Download, FileCode2, FileText, Subtitles } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { DropdownMenu } from '@/components/ui/dropdown-menu';
import { transcriptionApi } from '@/lib/api/endpoints';

export function TranscriptDownloadMenu({
  mediaId,
  disabled,
}: {
  mediaId: string;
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
          href: transcriptionApi.exportUrl(mediaId, 'srt'),
        },
        {
          key: 'vtt',
          label: 'WebVTT (.vtt)',
          icon: <FileCode2 className="size-4" />,
          href: transcriptionApi.exportUrl(mediaId, 'vtt'),
        },
        {
          key: 'txt',
          label: 'Plain text (.txt)',
          icon: <FileText className="size-4" />,
          href: transcriptionApi.exportUrl(mediaId, 'txt'),
        },
      ]}
    />
  );
}
