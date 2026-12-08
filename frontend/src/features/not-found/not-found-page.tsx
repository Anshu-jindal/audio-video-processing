import { Compass } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';

export function NotFoundPage() {
  const navigate = useNavigate();

  return (
    <EmptyState
      className="py-24"
      icon={<Compass className="size-6" />}
      title="Page not found"
      description="The page you're looking for doesn't exist or has moved."
      action={
        <Button variant="primary" onClick={() => navigate('/')}>
          Go to library
        </Button>
      }
    />
  );
}
