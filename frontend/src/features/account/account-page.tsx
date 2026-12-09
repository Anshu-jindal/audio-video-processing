import { PageHeader } from '@/components/layout/page-header';
import { PasswordCard } from './password-card';
import { ProfileCard } from './profile-card';
import { SessionsCard } from './sessions-card';

export function AccountPage() {
  return (
    <>
      <PageHeader
        title="Account"
        description="Manage your profile, password and signed-in devices."
      />

      <div className="mx-auto max-w-3xl space-y-6 lg:mx-0">
        <ProfileCard />
        <PasswordCard />
        <SessionsCard />
      </div>
    </>
  );
}
