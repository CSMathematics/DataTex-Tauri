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
import styles from "./ChatPanel.module.css";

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

interface MessageItemProps {
  message: Message;
  index: number;
  onInsertCode?: (code: string) => void;
  onDelete?: (index: number) => void;
  onRetry?: () => void;
}

export const MessageItem: React.FC<MessageItemProps> = ({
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

  const usage = message.usage;
  const modelInfo = message.providerId
    ? resolveModelInfo(
        message.providerId,
        message.modelId ?? "",
        message.modelId
          ? modelOverrides[modelOverrideKey(message.providerId, message.modelId)]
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
              onInsertCode={onInsertCode ?? (() => {})}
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
              <div className={styles.userText}>{message.content}</div>
            ) : (
              <div className={styles.markdown}>
                <ReactMarkdown
                  remarkPlugins={[remarkGfm, remarkMath]}
                  rehypePlugins={[rehypeKatex]}
                  components={markdownComponents}
                >
                  {message.content}
                </ReactMarkdown>
              </div>
            )}
          </div>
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
