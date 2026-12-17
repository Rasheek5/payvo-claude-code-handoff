import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Json } from '@/components/Code';
import { Endpoint, Verb } from '@/components/Endpoint';
import { ObjectFields } from '@/components/Fields';
import { Md } from '@/components/Md';
import { Page } from '@/components/Page';
import { RESOURCES, resourceBySlug } from '@/lib/reference';

type Props = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return RESOURCES.map((r) => ({ slug: r.slug }));
}

export const dynamicParams = false;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const resource = resourceBySlug((await params).slug);
  return { title: resource ? `${resource.title} API` : 'API reference' };
}

export default async function ResourcePage({ params }: Props) {
  const resource = resourceBySlug((await params).slug);
  if (!resource) notFound();

  return (
    <Page path={`/reference/${resource.slug}`} title={resource.title} lead={<Md text={resource.intro} />} wide>
      <table className="tbl narrow">
        <tbody>
          {resource.endpoints.map((e) => (
            <tr key={e.id}>
              <td>
                <a href={`#${e.id}`}>
                  <Verb method={e.method} path={e.path} />
                </a>
              </td>
              <td>{e.title}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <section className="endpoint" id="object">
        <div>
          <h2>
            <a className="anchor" href="#object">
              {resource.object.name}
            </a>
          </h2>
          <ObjectFields fields={resource.object.fields} />
        </div>
        <div className="col-code">
          <Json value={resource.object.example} title={resource.object.name.replace(/^The /, '')} />
        </div>
      </section>

      {resource.endpoints.map((e) => (
        <Endpoint key={e.id} endpoint={e} />
      ))}
    </Page>
  );
}
