import { KINDS } from "@dg/model/kinds";
import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { loadExamples, pngDiagram } from "../../shared/api.ts";
import { highlightToHtml } from "../../shared/dg-language.ts";
import { AppLink } from "../../components/AppLink.tsx";
import { usePageMeta } from "../../app/meta.ts";
import { keys } from "../../app/keys.ts";
import { LiveExample } from "./LiveExample.tsx";
import { DestinationCards } from "./DestinationCards.tsx";

const COMPARISON_FILE = "place-order.dg";

/**
 * The two crops of the same drawing: a plain export and the one made for
 * Google Docs. The blobs are turned into object URLs and released again when
 * the page goes away.
 */
function DocsComparison() {
  const examples = useQuery({ queryKey: keys.examples, queryFn: ({ signal }) => loadExamples(signal), staleTime: 5 * 60_000 });
  const low = useQuery({
    queryKey: ["public", "docs-comparison", "low", examples.dataUpdatedAt],
    queryFn: ({ signal }) => pngDiagram(examples.data ?? {}, COMPARISON_FILE, { theme: "light", scale: 1 }, signal),
    enabled: examples.isSuccess,
    staleTime: 5 * 60_000,
  });
  const high = useQuery({
    queryKey: ["public", "docs-comparison", "high", examples.dataUpdatedAt],
    queryFn: ({ signal }) => pngDiagram(examples.data ?? {}, COMPARISON_FILE, { theme: "light", docs: true }, signal),
    enabled: examples.isSuccess,
    staleTime: 5 * 60_000,
  });
  const lowRef = useRef<HTMLImageElement>(null);
  const highRef = useRef<HTMLImageElement>(null);

  useEffect(() => {
    const lowUrl = low.data ? URL.createObjectURL(low.data) : undefined;
    const highUrl = high.data ? URL.createObjectURL(high.data) : undefined;
    if (lowRef.current && lowUrl) lowRef.current.src = lowUrl;
    if (highRef.current && highUrl) highRef.current.src = highUrl;
    return () => {
      if (lowUrl) URL.revokeObjectURL(lowUrl);
      if (highUrl) URL.revokeObjectURL(highUrl);
    };
  }, [low.data, high.data]);

  return (
    <div className="comparison">
      <figure>
        <div className="zoom-frame">
          <img className="zoom-low" alt="Drawing exported as a 1× PNG, blurry when zoomed" width="692" height="594" ref={lowRef} />
        </div>
        <figcaption>
          <span className="mark-bad">Typical export</span> 1× PNG, 692 px wide
        </figcaption>
      </figure>
      <figure>
        <div className="zoom-frame">
          <img className="zoom-high" alt="The same drawing from Copy for Docs, sharp when zoomed" width="692" height="594" ref={highRef} />
        </div>
        <figcaption>
          <span className="mark-good">Copy for Docs</span> 1,872 px wide, pastes at page width
        </figcaption>
      </figure>
    </div>
  );
}

const REVIEW_CODE = `<span class="ln">5</span><span class="hl-variable">customer</span> <span class="hl-operator">-&gt;</span> <span class="hl-variable">checkout</span><span class="hl-operator">:</span><span class="hl-text"> POST /orders</span>
<span class="ln">6</span><span class="hl-variable">checkout</span> <span class="hl-operator">-&gt;</span> <span class="pencil-mark">redsi</span><span class="hl-operator">:</span><span class="hl-text"> SET cart lock NX</span>
<span class="ln">7</span><span class="hl-variable">checkout</span> <span class="hl-operator">-&gt;</span> <span class="hl-variable">redis</span><span class="hl-operator">:</span><span class="hl-text"> SET cart lock NX</span>`;

const REVIEW_JSON = `{
  <span class="hl-property">"code"</span>: <span class="hl-string">"E104"</span>,
  <span class="hl-property">"message"</span>: <span class="hl-string">"unknown node \\"redsi\\"; did you mean \\"redis\\"?"</span>,
  <span class="hl-property">"line"</span>: <span class="hl-number">6</span>, <span class="hl-property">"column"</span>: <span class="hl-number">13</span>,
  <span class="hl-property">"fix"</span>: { <span class="hl-property">"text"</span>: <span class="hl-string">"redis"</span>, <span class="hl-property">"endColumn"</span>: <span class="hl-number">18</span> }
}`;

export function HomePage() {
  usePageMeta("dg: diagrams you write as text");
  return (
    <main id="main">
      <section className="intro" aria-labelledby="intro-title">
        <div className="container intro-copy">
          <p className="eyebrow">{Object.keys(KINDS).length} diagram kinds, one small language</p>
          <h1 id="intro-title">
            Diagrams you write as text and{" "}
            <em className="scribble">
              paste anywhere
              <svg className="scribble-line" viewBox="0 0 300 24" preserveAspectRatio="none" aria-hidden="true">
                <path d="M5 15 C 48 10, 96 7, 148 9 C 196 11, 244 14, 292 7" pathLength="1" />
                <path d="M24 19 C 90 14, 170 13, 268 13" pathLength="1" />
              </svg>
            </em>
          </h1>
          <p className="lead">
            Sequences, flows, cloud architecture, schemas, timelines and more, from a few lines of text. Sharp in Google Docs, at home in GitHub and GitLab, and short enough for an AI agent to write and fix.
          </p>
          <div className="intro-actions">
            <AppLink className="btn btn-primary btn-lg" href="/editor">
              Open the editor
            </AppLink>
            <AppLink className="btn btn-outline btn-lg" href="/docs">
              Read the docs
            </AppLink>
          </div>
        </div>

        <div className="container">
          <LiveExample />
        </div>
      </section>

      <section className="band" aria-labelledby="docs-test-title">
        <div className="container">
          <div className="band-head">
            <h2 id="docs-test-title">The Google Docs test</h2>
            <p>
              Docs won’t take SVG, so most diagrams arrive as a small PNG that blurs the moment someone zooms in. dg copies a PNG at three times the page width, under Docs’ 25&#8209;megapixel limit, so text stays crisp. Both crops below are the same drawing, zoomed to 400%.
            </p>
          </div>
          <DocsComparison />
        </div>
      </section>

      <section className="band band-split" aria-labelledby="markup-title">
        <div className="container split">
          <div className="band-head">
            <h2 id="markup-title">Mistakes come back marked up</h2>
            <p>
              Every problem names the line, the column and, when it can, the exact replacement. In the editor that’s a one-click fix. An agent gets the same thing as JSON and corrects its diagram on the next try instead of starting over.
            </p>
            <ul className="facts">
              <li>
                <strong>About 50 tokens</strong> for a sequence diagram that takes 1,200 as canvas XML.
              </li>
              <li>
                <strong>Same input, same SVG,</strong> byte for byte, so diffs stay readable.
              </li>
              <li>
                <strong>Loose in, strict out:</strong> <code>a-&gt;b: yes</code> formats to <code>a -&gt; b &quot;yes&quot;</code>.
              </li>
            </ul>
          </div>
          <div className="review">
            <pre className="code-block review-code">
              <code dangerouslySetInnerHTML={{ __html: REVIEW_CODE }} />
            </pre>
            <p className="margin-note" aria-hidden="true">
              redis?
            </p>
            <pre className="code-block review-json">
              <code dangerouslySetInnerHTML={{ __html: REVIEW_JSON }} />
            </pre>
          </div>
        </div>
      </section>

      <section className="band" aria-labelledby="process-title">
        <div className="container">
          <div className="band-head">
            <h2 id="process-title">Model once, draw many views</h2>
            <p>Name the parts of a system in one file. Every sequence diagram and architecture view reuses those names, so renaming a service updates all of them.</p>
          </div>
          <ol className="process">
            <li>
              <span className="step-no">1</span>
              <h3>Model the system</h3>
              <pre className="code-block" dangerouslySetInnerHTML={{ __html: `<code>${highlightToHtml("model shop\nperson customer \"Customer\"\nservice checkout \"Checkout\"\nstore redis \"Redis\"\ncheckout -> redis \"cart locks\"")}</code>` }} />
            </li>
            <li>
              <span className="step-no">2</span>
              <h3>Draw a view</h3>
              <pre className="code-block" dangerouslySetInnerHTML={{ __html: `<code>${highlightToHtml("sequence \"Place an order\"\nuse ./system.dg\ncustomer -> checkout: POST /orders\ncheckout -> redis: SET cart lock NX")}</code>` }} />
            </li>
            <li>
              <span className="step-no">3</span>
              <h3>Paste it where the doc lives</h3>
              <p>Copy for Google Docs, commit the SVG next to your Markdown, or download a PNG for slides.</p>
            </li>
          </ol>
        </div>
      </section>

      <section className="band" aria-labelledby="where-title">
        <div className="container">
          <div className="band-head">
            <h2 id="where-title">Where it goes</h2>
            <p>The same diagram, in the shape each place wants.</p>
          </div>
          <DestinationCards />
        </div>
      </section>
    </main>
  );
}
