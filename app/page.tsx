import type { ReactNode } from "react";
import {
  AudioLines,
  Layers,
  MonitorSmartphone,
  Workflow,
} from "lucide-react";

import EcosystemDiagram from "@/components/site/EcosystemDiagram";
import GetStartedButton from "@/components/site/GetStartedButton";
import NetworkSphere from "@/components/site/NetworkSphere";
import Wordmark from "@/components/site/Wordmark";

const NAV_LINKS = [
  { label: "Capabilities", href: "#capabilities" },
  { label: "Technology", href: "#technology" },
  { label: "About", href: "#about" },
];

const CAPABILITIES = [
  {
    icon: AudioLines,
    title: "Voice Intelligence",
    body: "Push-to-talk conversation with spoken replies. ULTRON is being designed to follow a thread across a conversation, understand follow-up questions, and work in English and Hinglish.",
  },
  {
    icon: Layers,
    title: "Persistent Memory",
    body: "Facts, preferences and project context you approve are kept between sessions — and can be reviewed, corrected or deleted at any time. Guesses are never stored as facts.",
  },
  {
    icon: MonitorSmartphone,
    title: "Device Integration",
    body: "A small companion you install on your own computer, holding a short list of approved actions it is allowed to perform. It can be paused or revoked from that machine.",
  },
  {
    icon: Workflow,
    title: "Intelligent Automation",
    body: "Multi-step work — search, summarise, prepare a draft — assembled from typed tools with narrow permissions, rather than free-form commands.",
  },
];

const STEPS = [
  {
    number: "01",
    title: "Understand your intent",
    body: "You speak or type a request in plain language. ULTRON works out what you are asking for, and whether a tool is needed at all.",
  },
  {
    number: "02",
    title: "Process context and information",
    body: "Only the memories and connected data relevant to this request are pulled in, instead of replaying your entire history on every call.",
  },
  {
    number: "03",
    title: "Execute approved actions",
    body: "Anything consequential waits for your confirmation. When a tool runs, you see what it actually returned — success and failure are reported differently.",
  },
];

const TECHNOLOGY = [
  {
    name: "AI Models",
    body: "Model providers sit behind an adapter, so the assistant's memory and tool formats belong to ULTRON rather than to one vendor. A local model on your own machine is being considered as an optional mode, not a requirement.",
  },
  {
    name: "Long-term Memory",
    body: "Durable facts are stored separately from short-lived conversation context, and retrieved per request. You can inspect what is held, correct it, or erase it.",
  },
  {
    name: "Tool Calling",
    body: "Every action is a typed tool with a documented permission boundary and a recorded result. There is no path from a model's output to a shell.",
  },
  {
    name: "Local Desktop Agent",
    body: "A companion that runs under your own account, holds its own credentials, and exposes a short allowlist of actions. It can be paused, disconnected or removed locally.",
  },
];

const PRINCIPLES = [
  {
    title: "You approve before anything consequential",
    body: "Sending a message, deleting a file, changing a setting. ULTRON asks first, and the request is visible rather than buried in a log.",
  },
  {
    title: "Least privilege by default",
    body: "Each integration asks only for the permissions its feature needs. Gmail is planned to start with search, reading and drafting — without send permission.",
  },
  {
    title: "Credentials stay on the server",
    body: "Provider keys never reach a browser or a desktop bundle. Device credentials live in your operating system's own secret storage.",
  },
  {
    title: "A history you can read",
    body: "Every action, its outcome and its failure is recorded. An intention is never presented as a completed action.",
  },
];

function SectionHeading({
  title,
  lead,
  id,
}: {
  title: string;
  lead: string;
  id?: string;
}) {
  return (
    <div className="grid gap-5 md:grid-cols-12 md:items-end md:gap-8">
      <h2
        id={id}
        className="text-[clamp(1.85rem,3.3vw,2.85rem)] font-medium leading-[1.06] tracking-[-0.03em] md:col-span-7"
      >
        {title}
      </h2>
      <p className="max-w-[46ch] text-[16px] leading-[1.65] text-graphite md:col-span-5 md:justify-self-end">
        {lead}
      </p>
    </div>
  );
}

function Section({
  id,
  children,
  className,
}: {
  id?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section id={id} className={className ?? "border-t border-hair bg-paper"}>
      <div className="shell py-20 sm:py-24 lg:py-32">{children}</div>
    </section>
  );
}

export default function Page() {
  const year = new Date().getFullYear();

  return (
    <>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-[4px] focus:bg-ink focus:px-4 focus:py-2 focus:text-[14px] focus:text-white"
      >
        Skip to content
      </a>

      <header className="sticky top-0 z-40 border-b border-hair bg-paper/85 backdrop-blur-md">
        <div className="shell flex h-16 items-center justify-between gap-6">
          <a
            href="#top"
            className="rounded-[2px] text-ink transition-opacity duration-200 hover:opacity-70"
          >
            <Wordmark />
          </a>

          <nav aria-label="Primary" className="hidden md:block">
            <ul className="flex items-center gap-8">
              {NAV_LINKS.map((link) => (
                <li key={link.href}>
                  <a
                    href={link.href}
                    className="text-[15px] text-graphite transition-colors duration-200 hover:text-ink"
                  >
                    {link.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>

          <GetStartedButton className="shrink-0" />
        </div>
      </header>

      <main id="main">
        {/* Hero */}
        <section id="top" className="border-b border-hair bg-paper">
          <div className="shell grid items-center gap-14 py-16 sm:py-20 lg:grid-cols-12 lg:gap-10 lg:py-28 [@media(max-height:520px)]:gap-8 [@media(max-height:520px)]:py-10">
            <div className="lg:col-span-6">
              <h1 className="max-w-[15ch] text-[clamp(2.55rem,6.4vw,4.6rem)] font-medium leading-[0.98] tracking-[-0.035em] text-ink [@media(max-height:520px)]:text-[2.05rem]">
                Your world. One intelligent assistant.
              </h1>
              <p className="mt-7 max-w-[48ch] text-[17px] leading-[1.65] text-graphite">
                ULTRON is a personal AI assistant in development: designed to
                listen, remember what matters, and carry out approved actions
                across your devices, your inbox and your workflows — with one
                continuous thread of context.
              </p>
              <div className="mt-10 flex flex-wrap items-center gap-4">
                <a
                  href="/assistant"
                  className="inline-flex min-h-11 items-center justify-center rounded-[4px] bg-ink px-6 text-[15px] font-medium tracking-[-0.01em] text-white transition-colors duration-200 hover:bg-charcoal"
                >
                  Explore ULTRON
                </a>
              </div>
              <p className="mt-8 max-w-[46ch] text-[13.5px] leading-[1.6] text-graphite">
                In development. Nothing on this page is connected to your
                devices, files or accounts yet.
              </p>
            </div>

            <div className="lg:col-span-6">
              <div className="mx-auto aspect-square w-full max-w-[min(560px,72dvh)]">
                <NetworkSphere />
              </div>
            </div>
          </div>
        </section>

        {/* Capabilities */}
        <Section id="capabilities">
          <SectionHeading
            title="What it is being built to do"
            lead="Four capabilities, in the order they are planned. Each one has to be reliable before the next is added."
          />

          <div className="mt-14 grid gap-px overflow-hidden rounded-[4px] border border-hair bg-hair sm:grid-cols-2 lg:mt-20 lg:grid-cols-4">
            {CAPABILITIES.map((item) => {
              const Icon = item.icon;
              return (
                <article
                  key={item.title}
                  className="flex flex-col bg-paper p-7 sm:p-8"
                >
                  <span
                    aria-hidden="true"
                    className="flex size-10 items-center justify-center rounded-[4px] border border-hair text-ink"
                  >
                    <Icon size={20} strokeWidth={1.4} />
                  </span>
                  <h3 className="mt-6 text-[19px] font-medium tracking-[-0.02em]">
                    {item.title}
                  </h3>
                  <p className="mt-3 text-[15px] leading-[1.65] text-graphite">
                    {item.body}
                  </p>
                </article>
              );
            })}
          </div>
        </Section>

        {/* How it works */}
        <section id="how-it-works" className="border-t border-hair bg-wash">
          <div className="shell py-20 sm:py-24 lg:py-32">
            <SectionHeading
              title="One request, three movements"
              lead="A chatbot stops after the answer. ULTRON is meant to carry the request through to a result you can verify."
            />

            <ol className="mt-14 grid gap-10 sm:gap-8 lg:mt-20 lg:grid-cols-3">
              {STEPS.map((step) => (
                <li key={step.number} className="border-t border-ink/15 pt-6">
                  <span className="block text-[13px] font-medium tabular-nums tracking-[0.08em] text-graphite">
                    {step.number}
                  </span>
                  <h3 className="mt-4 text-[21px] font-medium leading-[1.25] tracking-[-0.02em]">
                    {step.title}
                  </h3>
                  <p className="mt-3 max-w-[40ch] text-[15px] leading-[1.65] text-graphite">
                    {step.body}
                  </p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Connected ecosystem */}
        <Section id="ecosystem">
          <SectionHeading
            title="Every surface is a separate client"
            lead="Each one gets its own permissions. Connecting your phone does not hand it your desktop's abilities, and a wearable is only added once the device and its APIs are understood."
          />

          <div className="mt-12 lg:mt-16">
            <EcosystemDiagram />
          </div>

          <p className="mt-10 max-w-[62ch] text-[15px] leading-[1.65] text-graphite">
            The desktop companion is the only piece that touches your own
            machine, and it talks outward to the assistant rather than accepting
            commands from anywhere. Mobile and wearable access are planned for
            later phases, after the assistant workflow itself is dependable.
          </p>
        </Section>

        {/* Technology */}
        <Section id="technology">
          <div className="grid gap-12 lg:grid-cols-12 lg:gap-16">
            <div className="lg:col-span-5">
              <h2 className="text-[clamp(1.85rem,3.3vw,2.85rem)] font-medium leading-[1.06] tracking-[-0.03em]">
                Built as separate, replaceable parts
              </h2>
              <p className="mt-6 max-w-[44ch] text-[16px] leading-[1.65] text-graphite">
                Nothing in ULTRON is tied to one model vendor. The assistant&apos;s
                memory and its tools are described in its own terms, so the
                model behind it can change without rewriting the rest.
              </p>
              <p className="mt-4 max-w-[44ch] text-[16px] leading-[1.65] text-graphite">
                The cloud service and the device-local companion keep different
                boundaries: one holds conversation and integrations, the other
                holds a short list of approved local actions.
              </p>
            </div>

            <dl className="lg:col-span-7">
              {TECHNOLOGY.map((item) => (
                <div
                  key={item.name}
                  className="grid gap-2 border-t border-hair py-7 sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)] sm:gap-8"
                >
                  <dt className="text-[17px] font-medium tracking-[-0.01em]">
                    {item.name}
                  </dt>
                  <dd className="max-w-[54ch] text-[15px] leading-[1.65] text-graphite">
                    {item.body}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </Section>

        {/* Privacy and control */}
        <section id="about" className="bg-ink text-white">
          <div className="shell py-20 sm:py-24 lg:py-32">
            <div className="grid gap-5 md:grid-cols-12 md:items-end md:gap-8">
              <h2 className="text-[clamp(1.85rem,3.3vw,2.85rem)] font-medium leading-[1.06] tracking-[-0.03em] md:col-span-7">
                Nothing happens on your machine that you did not allow
              </h2>
              <p className="max-w-[46ch] text-[16px] leading-[1.65] text-white/60 md:col-span-5 md:justify-self-end">
                These are design rules for the project, not features already
                shipped. They are the reason the build is being staged slowly.
              </p>
            </div>

            <ul className="mt-14 grid gap-px overflow-hidden border-t border-white/15 sm:grid-cols-2 lg:mt-20">
              {PRINCIPLES.map((principle) => (
                <li
                  key={principle.title}
                  className="border-b border-white/15 py-8 sm:pr-8 sm:odd:border-r sm:odd:pr-8 sm:even:pl-8"
                >
                  <h3 className="text-[19px] font-medium tracking-[-0.02em]">
                    {principle.title}
                  </h3>
                  <p className="mt-3 max-w-[46ch] text-[15px] leading-[1.65] text-white/60">
                    {principle.body}
                  </p>
                </li>
              ))}
            </ul>

            <p className="mt-10 max-w-[60ch] text-[15px] leading-[1.65] text-white/60">
              Local actions are never exposed as unrestricted machine access,
              and model-generated text is never passed straight to a command
              runner.
            </p>
          </div>
        </section>

        {/* Final call to action */}
        <section id="get-started" className="bg-paper">
          <div className="shell py-20 sm:py-24 lg:py-32">
            <div className="grid gap-8 border border-hair p-8 sm:p-12 lg:grid-cols-12 lg:items-end lg:gap-12 lg:p-16">
              <div className="lg:col-span-7">
                <h2 className="max-w-[18ch] text-[clamp(2rem,4.2vw,3.4rem)] font-medium leading-[1.02] tracking-[-0.03em]">
                  An assistant that works with you.
                </h2>
              </div>
              <div className="lg:col-span-5">
                <p className="max-w-[42ch] text-[16px] leading-[1.65] text-graphite">
                  ULTRON is being built in deliberate stages: a dependable text
                  assistant first, then voice, then a small set of real
                  integrations. Early access is not open yet.
                </p>
                <div className="mt-8">
                  <GetStartedButton />
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-hair bg-paper">
        <div className="shell flex flex-col gap-8 py-12 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <a
              href="#top"
              className="inline-block rounded-[2px] text-ink transition-opacity duration-200 hover:opacity-70"
            >
              <Wordmark />
            </a>
            <p className="mt-4 max-w-[34ch] text-[14px] leading-[1.6] text-graphite">
              A personal AI operating system, in development.
            </p>
          </div>

          <nav aria-label="Footer">
            <ul className="flex flex-col gap-3 sm:items-end">
              {[
                ...NAV_LINKS,
                { label: "How it works", href: "#how-it-works" },
                { label: "Get started", href: "#get-started" },
              ].map((link) => (
                <li key={link.href}>
                  <a
                    href={link.href}
                    className="text-[15px] text-graphite transition-colors duration-200 hover:text-ink"
                  >
                    {link.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        </div>

        <div className="shell border-t border-hair py-6">
          <p className="text-[13.5px] text-graphite">
            © {year} ULTRON. Planned capabilities are described as planned.
          </p>
        </div>
      </footer>
    </>
  );
}
