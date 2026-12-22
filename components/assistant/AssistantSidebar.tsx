"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Activity,
  Eye,
  Folder,
  FolderPlus,
  Mail,
  MessageSquare,
  PanelLeftClose,
  Plus,
  Settings,
  Trash2,
  X,
} from "lucide-react";

import {
  groupConversationsByDate,
  type AssistantProject,
  type ConversationRecord,
} from "@/lib/assistant/history";

interface AssistantSidebarProps {
  open: boolean;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onToggleCollapse: () => void;
  conversations: ConversationRecord[];
  activeConversationId: string | null;
  onNewConversation: () => void;
  onSelectConversation: (id: string) => void;
  onDeleteConversation: (id: string) => void;
  projects: AssistantProject[];
  activeProjectId: string | null;
  onSelectProject: (id: string | null) => void;
  onCreateProject: (name: string) => void;
  onDeleteProject: (id: string) => void;
  onOpenSettings: () => void;
  onOpenStatus: () => void;
  onOpenGmail: () => void;
  onOpenObserver: () => void;
  statusHealthy: boolean | null;
}

function SidebarContent({
  onCloseMobile,
  onToggleCollapse,
  conversations,
  activeConversationId,
  onNewConversation,
  onSelectConversation,
  onDeleteConversation,
  projects,
  activeProjectId,
  onSelectProject,
  onCreateProject,
  onDeleteProject,
  onOpenSettings,
  onOpenStatus,
  onOpenGmail,
  onOpenObserver,
  statusHealthy,
  isMobile,
}: Omit<AssistantSidebarProps, "open" | "mobileOpen"> & { isMobile: boolean }) {
  const [creatingProject, setCreatingProject] = useState(false);
  const [projectName, setProjectName] = useState("");

  const filteredConversations = activeProjectId
    ? conversations.filter((item) => item.projectId === activeProjectId)
    : conversations;

  const groups = groupConversationsByDate(filteredConversations);

  const handleProjectSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const cleaned = projectName.trim();
    if (!cleaned) return;
    onCreateProject(cleaned);
    setProjectName("");
    setCreatingProject(false);
  };

  return (
    <div className="flex h-full flex-col bg-[#F7F7F5] text-[#0B0B0C]">
      {/* Brand header */}
      <div className="flex h-14 shrink-0 items-center justify-between px-4">
        <Link
          href="/"
          className="flex items-center gap-2.5 text-[0.8rem] font-semibold tracking-[0.22em] text-[#0B0B0C] transition-opacity hover:opacity-70"
        >
          <span
            aria-hidden="true"
            className="grid h-6 w-6 place-items-center rounded-md border border-[#E5E5E2] bg-[#FFFFFF]"
          >
            <span className="h-2 w-2 rounded-full bg-[#0B0B0C]" />
          </span>
          ULTRON
        </Link>

        <button
          type="button"
          onClick={isMobile ? onCloseMobile : onToggleCollapse}
          aria-label={isMobile ? "Close sidebar" : "Collapse sidebar"}
          title={isMobile ? "Close sidebar" : "Collapse sidebar (Ctrl+B)"}
          className="grid h-7 w-7 place-items-center rounded-md text-[#6C6C72] transition-colors hover:bg-black/[0.05] hover:text-[#0B0B0C]"
        >
          {isMobile ? (
            <X className="h-4 w-4" aria-hidden="true" />
          ) : (
            <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
      </div>

      {/* Primary New conversation button */}
      <div className="px-3 pb-3">
        <button
          type="button"
          onClick={() => {
            onNewConversation();
            if (isMobile) onCloseMobile();
          }}
          className="group flex h-9 w-full items-center justify-between rounded-lg border border-[#E5E5E2] bg-[#FFFFFF] px-3 text-[0.8125rem] font-medium text-[#0B0B0C] transition-all hover:border-[#0B0B0C]/25 hover:bg-[#EFEFED]"
        >
          <span className="flex items-center gap-2">
            <Plus className="h-3.5 w-3.5 text-[#0B0B0C]" aria-hidden="true" />
            New conversation
          </span>
          <kbd className="hidden rounded border border-[#E5E5E2] bg-[#F7F7F5] px-1.5 py-0.5 font-sans text-[0.625rem] font-medium text-[#6C6C72] sm:inline">
            Ctrl K
          </kbd>
        </button>
      </div>

      {/* Scrollable navigation area */}
      <div className="assistant-scroll flex-1 space-y-5 overflow-y-auto px-3 pb-4">
        {/* Projects */}
        <section aria-label="Projects">
          <div className="mb-1.5 flex items-center justify-between px-2">
            <span className="text-[0.66rem] font-medium uppercase tracking-[0.14em] text-[#6C6C72]">
              Projects
            </span>
            <button
              type="button"
              onClick={() => setCreatingProject((prev) => !prev)}
              aria-label="Create project"
              className="grid h-5 w-5 place-items-center rounded text-[#6C6C72] transition-colors hover:bg-black/[0.05] hover:text-[#0B0B0C]"
            >
              <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          {creatingProject ? (
            <form onSubmit={handleProjectSubmit} className="mb-2 flex gap-1.5 px-1">
              <input
                type="text"
                value={projectName}
                onChange={(event) => setProjectName(event.target.value)}
                placeholder="Project name"
                autoFocus
                maxLength={36}
                className="h-8 min-w-0 flex-1 rounded-md border border-[#E5E5E2] bg-[#FFFFFF] px-2.5 text-[0.78rem] text-[#0B0B0C] placeholder:text-[#6C6C72]/70 focus:border-[#0B0B0C]/40 focus:outline-none"
              />
              <button
                type="submit"
                className="h-8 rounded-md bg-[#0B0B0C] px-2.5 text-[0.75rem] font-medium text-white transition-colors hover:bg-[#2B2B2F]"
              >
                Add
              </button>
            </form>
          ) : null}

          <div className="space-y-0.5">
            {projects.length > 0 ? (
              <button
                type="button"
                onClick={() => onSelectProject(null)}
                className={[
                  "flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-[0.8rem] transition-colors",
                  activeProjectId === null
                    ? "bg-black/[0.06] text-[#0B0B0C]"
                    : "text-[#6C6C72] hover:bg-black/[0.04] hover:text-[#0B0B0C]",
                ].join(" ")}
              >
                <MessageSquare className="h-3.5 w-3.5 shrink-0 opacity-75" aria-hidden="true" />
                <span className="truncate">All conversations</span>
              </button>
            ) : null}

            {projects.map((project) => {
              const selected = activeProjectId === project.id;
              return (
                <div
                  key={project.id}
                  className={[
                    "group flex h-8 items-center gap-1 rounded-md px-2 transition-colors",
                    selected
                      ? "bg-black/[0.07] text-[#0B0B0C]"
                      : "text-[#6C6C72] hover:bg-black/[0.04] hover:text-[#0B0B0C]",
                  ].join(" ")}
                >
                  <button
                    type="button"
                    onClick={() => onSelectProject(selected ? null : project.id)}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left text-[0.8rem]"
                  >
                    <Folder
                      className={`h-3.5 w-3.5 shrink-0 ${selected ? "text-[#0B0B0C]" : "opacity-70"}`}
                      aria-hidden="true"
                    />
                    <span className="truncate">{project.name}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteProject(project.id)}
                    aria-label={`Delete project ${project.name}`}
                    className="grid h-5 w-5 shrink-0 place-items-center rounded text-[#6C6C72] opacity-0 transition-all hover:bg-black/[0.07] hover:text-[#0B0B0C] group-hover:opacity-100 focus-visible:opacity-100"
                  >
                    <Trash2 className="h-3 w-3" aria-hidden="true" />
                  </button>
                </div>
              );
            })}

            {projects.length === 0 && !creatingProject ? (
              <p className="px-2 py-1 text-[0.74rem] text-[#6C6C72]/75">
                No projects yet.
              </p>
            ) : null}
          </div>
        </section>

        {/* Conversation history */}
        <section aria-label="Conversation history">
          <div className="mb-1.5 px-2">
            <span className="text-[0.66rem] font-medium uppercase tracking-[0.14em] text-[#6C6C72]">
              History
            </span>
          </div>

          {groups.length === 0 ? (
            <p className="px-2 py-2 text-[0.75rem] leading-relaxed text-[#6C6C72]/75">
              {activeProjectId
                ? "No conversations in this project yet."
                : "Your conversations will appear here."}
            </p>
          ) : (
            <div className="space-y-4">
              {groups.map((group) => (
                <div key={group.label}>
                  <p className="mb-1 px-2 text-[0.66rem] font-medium text-[#6C6C72]/70">
                    {group.label}
                  </p>
                  <ul className="space-y-0.5">
                    {group.items.map((item) => {
                      const active = item.id === activeConversationId;
                      return (
                        <li
                          key={item.id}
                          className={[
                            "group flex h-8 items-center gap-1 rounded-md px-2 transition-colors",
                            active
                              ? "bg-[#FFFFFF] text-[#0B0B0C] ring-1 ring-[#E5E5E2]"
                              : "text-[#6C6C72] hover:bg-black/[0.04] hover:text-[#0B0B0C]",
                          ].join(" ")}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              onSelectConversation(item.id);
                              if (isMobile) onCloseMobile();
                            }}
                            className="min-w-0 flex-1 truncate text-left text-[0.8rem]"
                            title={item.title}
                          >
                            {item.title}
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteConversation(item.id)}
                            aria-label={`Delete conversation ${item.title}`}
                            className="grid h-5 w-5 shrink-0 place-items-center rounded text-[#6C6C72] opacity-0 transition-all hover:bg-black/[0.07] hover:text-[#0B0B0C] group-hover:opacity-100 focus-visible:opacity-100"
                          >
                            <Trash2 className="h-3 w-3" aria-hidden="true" />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Bottom utility navigation */}
      <div className="shrink-0 space-y-0.5 border-t border-[#E5E5E2] p-3">
        <button
          type="button"
          onClick={() => {
            onOpenObserver();
            if (isMobile) onCloseMobile();
          }}
          className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-[0.8rem] text-[#6C6C72] transition-colors hover:bg-black/[0.04] hover:text-[#0B0B0C]"
        >
          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
          Screen Observer
        </button>

        <button
          type="button"
          onClick={() => {
            onOpenGmail();
            if (isMobile) onCloseMobile();
          }}
          className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-[0.8rem] text-[#6C6C72] transition-colors hover:bg-black/[0.04] hover:text-[#0B0B0C]"
        >
          <Mail className="h-3.5 w-3.5" aria-hidden="true" />
          Gmail
        </button>

        <button
          type="button"
          onClick={() => {
            onOpenStatus();
            if (isMobile) onCloseMobile();
          }}
          className="flex h-9 w-full items-center justify-between rounded-lg px-2.5 text-[0.8rem] text-[#6C6C72] transition-colors hover:bg-black/[0.04] hover:text-[#0B0B0C]"
        >
          <span className="flex items-center gap-2.5">
            <Activity className="h-3.5 w-3.5" aria-hidden="true" />
            System status
          </span>
          <span
            aria-hidden="true"
            className={[
              "h-2 w-2 rounded-full",
              statusHealthy === true
                ? "bg-[#0B0B0C]"
                : statusHealthy === false
                  ? "border border-[#6C6C72] bg-transparent"
                  : "bg-[#6C6C72]/35",
            ].join(" ")}
          />
        </button>

        <button
          type="button"
          onClick={() => {
            onOpenSettings();
            if (isMobile) onCloseMobile();
          }}
          className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-[0.8rem] text-[#6C6C72] transition-colors hover:bg-black/[0.04] hover:text-[#0B0B0C]"
        >
          <Settings className="h-3.5 w-3.5" aria-hidden="true" />
          Settings
        </button>
      </div>
    </div>
  );
}

/**
 * Minimal desktop sidebar (collapsible) with slide-over drawer on smaller viewports.
 */
export default function AssistantSidebar(props: AssistantSidebarProps) {
  return (
    <>
      {/* Desktop rail */}
      <aside
        aria-label="Workspace navigation"
        className={[
          "hidden h-dvh shrink-0 overflow-hidden border-r border-[#E5E5E2] bg-[#F7F7F5] transition-[width] duration-250 ease-out md:block",
          props.open ? "w-[260px]" : "w-0 border-r-0",
        ].join(" ")}
      >
        <div className="h-full w-[260px]">
          <SidebarContent {...props} isMobile={false} />
        </div>
      </aside>

      {/* Mobile slide-over drawer */}
      {props.mobileOpen ? (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div
            className="fixed inset-0 bg-black/30 backdrop-blur-[2px]"
            aria-hidden="true"
            onClick={props.onCloseMobile}
          />
          <aside
            aria-label="Workspace navigation"
            className="relative z-10 h-dvh w-[272px] max-w-[82vw] border-r border-[#E5E5E2] bg-[#F7F7F5] shadow-xl"
          >
            <SidebarContent {...props} isMobile={true} />
          </aside>
        </div>
      ) : null}
    </>
  );
}
