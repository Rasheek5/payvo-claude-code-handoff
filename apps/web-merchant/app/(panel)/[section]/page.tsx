import { SectionPage } from '../section-page';

/** Any sidebar section that isn't built yet (built sections have their own folders, which take precedence). */
export default async function Section({ params }: { params: Promise<{ section: string }> }) {
  const { section } = await params;
  return <SectionPage href={`/${section}`} />;
}
