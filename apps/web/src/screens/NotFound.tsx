import { type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { FileQuestion } from 'lucide-react';
import { Button, EmptyState } from '@manifesto/ui';
import { useI18n } from '../i18n';

export default function NotFound(): ReactNode {
  const { t } = useI18n();
  return (
    <EmptyState
      icon={<FileQuestion className="size-10" />}
      title="Página não encontrada"
      description="A página que procura não existe ou não tem acesso a ela."
      action={
        <Link to="/">
          <Button variant="primary">{t('nav.overview')}</Button>
        </Link>
      }
    />
  );
}
