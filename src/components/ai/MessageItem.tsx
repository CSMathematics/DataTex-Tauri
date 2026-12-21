import React, { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActionIcon, Button, Tooltip } from "@mantine/core";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import "katex/dist/katex.min.css";
import {
  IconAlertTriangle,
  IconCheck,
  IconCopy,
  IconPlayerPlay,
  IconSparkles2,
  IconTrash,
  IconUser,
} from "@tabler/icons-react";
import { Message, useAIStore } from "../../stores/aiStore";
import {
  estimateCostUsd,
  formatTokenCount,
  formatUsd,
} from "../../services/aiUsage";
import {
  modelOverrideKey,
  resolveModelInfo,
} from "../../services/modelCatalog";
import {
  attachmentToneColor,
  AttachmentIcon,
} from "./AttachmentIcon";
import styles from "./ChatPanel.module.css";

const REMARK_PLUGINS = [remarkGfm, remarkMath];
const REHYPE_PLUGINS = [rehypeKatex];
const NOOP_INSERT_CODE = () => {};

interface CodeBlockProps {
  language: string;
  code: string;
  onInsertCode: (code: string) => void;
}

const CodeBlock: React.FC<CodeBlockProps> = ({
  language,
  code,
  onInsertCode,
}) => {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    },
    [],
  );

  const handleCopy = () => {
    void navigator.clipboard?.writeText(code);
    setCopied(true);
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    timeoutRef.current = setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className={styles.codeBlock}>
      <div className={styles.codeBlockHeader}>
        <span className={styles.codeLang}>{language || "code"}</span>
        <div className={styles.codeBlockActions}>
          <Tooltip label={copied ? t("ai.copied") : t("ai.copyCode")}>
            <ActionIcon
              size="xs"
              variant="subtle"
              className={`${styles.iconButton} ${copied ? styles.copied : ""}`}
              onClick={handleCopy}
              aria-label={copied ? t("ai.copied") : t("ai.copyCode")}
            >
              {copied ? <IconCheck size={13} /> : <IconCopy size={13} />}
            </ActionIcon>
          </Tooltip>
          {onInsertCode && (
            <Button
              size="compact-xs"
              variant="light"
              onClick={() => onInsertCode(code)}
            >
              {t("ai.insert")}
            </Button>
          )}
        </div>
      </div>
      <pre className={styles.codePre}>
        <code>{code}</code>
      </pre>
    </div>
  );
};

interface MessageMarkdownProps {
  content: string;
  onInsertCode?: (code: string) => void;
}

const MessageMarkdown: React.FC<MessageMarkdownProps> = React.memo(
  ({ content, onInsertCode }) => {
    const markdownComponents = useMemo(
      () => ({
        code(props: any) {
          const { children, className, node: _node, ...rest } = props;
          const match = /language-(\w+)/.exec(className || "");
          const codeContent = String(children).replace(/\n$/, "");
          if (match || codeContent.includes("\n")) {
            return (
              <CodeBlock
                language={match ? match[1].toUpperCase() : "CODE"}
                code={codeContent}
                onInsertCode={onInsertCode ?? NOOP_INSERT_CODE}
              />
            );
          }
          return (
            <code className={`${styles.inlineCode} ${className || ""}`} {...rest}>
              {children}
            </code>
          );
        },
        a({ children, ...props }: any) {
          return (
            <a target="_blank" rel="noopener noreferrer" {...props}>
              {children}
            </a>
          );
        },
      }),
      [onInsertCode],
    );

    return (
      <div className={styles.markdown}>
        <ReactMarkdown
          remarkPlugins={REMARK_PLUGINS}
          rehypePlugins={REHYPE_PLUGINS}
          components={markdownComponents}
        >
          {content}
        </ReactMarkdown>
      </div>
    );
  },
);
MessageMarkdown.displayName = "MessageMarkdown";

interface MessageItemProps {
  message: Message;
  index: number;
  onInsertCode?: (code: string) => void;
  onDelete?: (index: number) => void;
  onRetry?: () => void;
}

const MessageItemComponent: React.FC<MessageItemProps> = ({
  message,
  index,
  onInsertCode,
  onDelete,
  onRetry,
}) => {
  const { t, i18n } = useTranslation();
  const [copied, setCopied] = useState(false);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    },
    [],
  );

  const isUser = message.role === "user";
  const isError = Boolean(message.isError);
  const modelOverrides = useAIStore((state) => state.modelOverrides);
  const providerModels = useAIStore((state) => state.providerModels);

  const usage = message.usage;
  const modelInfo = message.providerId
    ? resolveModelInfo(
        message.providerId,
        message.modelId ?? "",
        message.modelId
          ? modelOverrides[modelOverrideKey(message.providerId, message.modelId)]
          : undefined,
        message.modelId
          ? providerModels[message.providerId]?.models.find(
              (entry) => entry.id === message.modelId,
            )
          : undefined,
      )
    : undefined;
  const estimatedCost = usage ? estimateCostUsd(modelInfo, usage) : undefined;
  const totalTokens =
    usage?.totalTokens ??
    (usage?.promptTokens !== undefined || usage?.completionTokens !== undefined
      ? (usage?.promptTokens ?? 0) + (usage?.completionTokens ?? 0)
      : undefined);
  const usageSummary =
    usage && totalTokens !== undefined
      ? [
          `${formatTokenCount(totalTokens)} tok`,
          usage.latencyMs !== undefined && usage.latencyMs !== null
            ? `${(usage.latencyMs / 1000).toFixed(1)}s`
            : null,
          estimatedCost !== undefined ? `~${formatUsd(estimatedCost)}` : null,
        ]
          .filter(Boolean)
          .join(" · ")
      : null;
  const usageTooltip = usage
    ? [
        `${t("ai.usage.in")}: ${formatTokenCount(usage.promptTokens ?? 0)}`,
        `${t("ai.usage.out")}: ${formatTokenCount(usage.completionTokens ?? 0)}`,
        (usage.reasoningTokens ?? 0) > 0
          ? `${t("ai.usage.thinking")}: ${formatTokenCount(usage.reasoningTokens ?? 0)}`
          : null,
        (usage.cachedTokens ?? 0) > 0
          ? `${t("ai.usage.cached")}: ${formatTokenCount(usage.cachedTokens ?? 0)}`
          : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : undefined;

  const handleCopyMessage = () => {
    void navigator.clipboard?.writeText(message.content);
    setCopied(true);
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    timeoutRef.current = setTimeout(() => setCopied(false), 2000);
  };

  const formattedTime = message.createdAt
    ? new Date(message.createdAt).toLocaleTimeString(i18n.language || "en", {
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;

  return (
    <div
      className={`${styles.messageRow} ${isUser ? styles.userRow : ""}`}
      data-role={message.role}
    >
      <span
        className={`${styles.avatar} ${
          !isUser ? styles.assistantAvatar : ""
        }`}
        aria-hidden="true"
      >
        {isUser ? (
          <IconUser size={14} />
        ) : (
          <IconSparkles2 size={14} />
        )}
      </span>

      <div
        className={`${styles.messageBody} ${isUser ? styles.userBody : ""}`}
      >
        {isError ? (
          <div className={styles.errorCallout} role="alert">
            <div className={styles.errorTitle}>
              <IconAlertTriangle size={13} aria-hidden="true" />
              <span>{t("ai.errorTitle")}</span>
            </div>
            <div className={styles.errorMessage}>{message.content}</div>
            {onRetry && (
              <Button
                className={styles.retryButton}
                size="compact-xs"
                variant="light"
                leftSection={<IconPlayerPlay size={12} />}
                onClick={onRetry}
              >
                {t("ai.retry")}
              </Button>
            )}
          </div>
        ) : (
          <div
            className={`${styles.bubble} ${
              isUser ? styles.userBubble : styles.assistantBubble
            }`}
          >
            {isUser ? (
              <>
                {message.attachments && message.attachments.length > 0 && (
                  <div className={styles.messageAttachments}>
                    {message.attachments.map((attachment, attachmentIndex) => {
                      const label =
                        attachment.kind === "skill"
                          ? `/${attachment.id}`
                          : attachment.title;
                      const tooltip =
                        attachment.kind === "skill"
                          ? [attachment.name, attachment.path]
                              .filter(Boolean)
                              .join(" · ")
                          : [
                              attachment.path,
                              attachment.collection,
                              attachment.truncated
                                ? t("ai.composer.suggestions.truncated")
                                : undefined,
                            ]
                              .filter(Boolean)
                              .join(" · ");
                      return (
                        <Tooltip
                          key={`${attachment.kind}:${attachment.kind === "skill" ? attachment.id : attachment.resourceId || attachment.path}:${attachmentIndex}`}
                          label={tooltip}
                          withArrow
                        >
                          <span
                            className={styles.messageAttachmentChip}
                            data-kind={attachment.kind}
                          >
                            <span
                              className={styles.messageAttachmentIcon}
                              style={{
                                color:
                                  attachment.kind === "skill"
                                    ? attachmentToneColor("skill")
                                    : attachmentToneColor(
                                        "resource",
                                        attachment.resourceKind,
                                        attachment.path,
                                      ),
                              }}
                              aria-hidden="true"
                            >
                              <AttachmentIcon
                                attachmentKind={attachment.kind}
                                resourceKind={
                                  attachment.kind === "resource"
                                    ? attachment.resourceKind
                                    : undefined
                                }
                                path={attachment.path}
                                size={11}
                              />
                            </span>
                            <span className={styles.messageAttachmentLabel}>
                              {label}
                            </span>
                            {attachment.kind === "resource" &&
                              attachment.collection && (
                                <span className={styles.messageAttachmentMeta}>
                                  {attachment.collection}
                                </span>
                              )}
                          </span>
                        </Tooltip>
                      );
                    })}
                  </div>
                )}
                <div className={styles.userText}>{message.content}</div>
              </>
            ) : (
              <MessageMarkdown
                content={message.content}
                onInsertCode={onInsertCode}
              />
            )}
          </div>
        )}

        {message.toolCalls && message.toolCalls.length > 0 && (
          <details className={styles.toolTrace}>
            <summary className={styles.toolTraceSummary}>
              {t("ai.toolTrace.title", {
                count: message.toolCalls.length,
                defaultValue: "Tools used ({{count}})",
              })}
            </summary>
            <div className={styles.toolTraceBody}>
              {message.toolCalls.map((trace, traceIndex) => (
                <div
                  key={trace.callId ?? `${trace.name}-${traceIndex}`}
                  className={styles.toolTraceEntry}
                  data-status={trace.status}
                >
                  <span className={styles.toolTraceName}>{trace.name}</span>
                  <span className={styles.toolTraceStatus}>{trace.status}</span>
                  {trace.resultPreview && (
                    <span className={styles.toolTraceResult}>
                      {trace.resultPreview.length > 180
                        ? `${trace.resultPreview.slice(0, 180)}…`
                        : trace.resultPreview}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </details>
        )}

        <div className={styles.messageMeta}>
          {!isUser && (
            <span className={styles.messageMetaLabel}>
              {message.model
                ? message.model
                : t("ai.assistant")}
              {formattedTime ? ` · ${formattedTime}` : ""}
            </span>
          )}
          {isUser && formattedTime && (
            <span className={styles.messageMetaLabel}>{formattedTime}</span>
          )}

          {!isUser && usageSummary && (
            <Tooltip label={usageTooltip}>
              <span className={styles.usageMeta}>{usageSummary}</span>
            </Tooltip>
          )}

          <span className={styles.messageActions}>
            <Tooltip label={copied ? t("ai.copied") : t("ai.copyMessage")}>
              <ActionIcon
                size="xs"
                variant="subtle"
                className={`${styles.iconButton} ${
                  copied ? styles.copied : ""
                }`}
                onClick={handleCopyMessage}
                aria-label={copied ? t("ai.copied") : t("ai.copyMessage")}
              >
                {copied ? <IconCheck size={12} /> : <IconCopy size={12} />}
              </ActionIcon>
            </Tooltip>
            {onDelete && (
              <Tooltip label={t("ai.deleteMessage")}>
                <ActionIcon
                  size="xs"
                  variant="subtle"
                  className={styles.iconButton}
                  onClick={() => onDelete(index)}
                  aria-label={t("ai.deleteMessage")}
                >
                  <IconTrash size={12} />
                </ActionIcon>
              </Tooltip>
            )}
          </span>
        </div>
      </div>
    </div>
  );
};

export const MessageItem = React.memo(MessageItemComponent);
MessageItem.displayName = "MessageItem";
