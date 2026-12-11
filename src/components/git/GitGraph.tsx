import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Box, Text, Badge, Group, Tooltip, Menu } from "@mantine/core";
import { formatDistanceToNow } from "date-fns";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faCopy,
  faCodeBranch,
  faCheck,
  faUndo,
} from "@fortawesome/free-solid-svg-icons";

// Types
export interface GitCommitInfo {
  id: string;
  short_id: string;
  message: string;
  author_name: string;
  author_email: string;
  timestamp: number;
  parent_ids: string[];
  refs?: string[];
}

interface GitGraphProps {
  commits: GitCommitInfo[];
  onSelectCommit: (commit: GitCommitInfo) => void;
  activeCommitId: string | null;
  onCheckoutCommit?: (commitId: string) => void;
  onCherryPick?: (commitId: string) => void;
  onRevertCommit?: (commitId: string) => void;
}

interface GraphNode {
  commit: GitCommitInfo;
  firstLine: string;
  relativeTime: string;
  x: number;
  y: number;
  color: string;
  lane: number;
}

interface GraphEdgePath {
  d: string;
  color: string;
}

const LANES_COLORS = [
  "#00bcd4", // Cyan
  "#e91e63", // Pink
  "#4caf50", // Green
  "#ff9800", // Orange
  "#9c27b0", // Purple
  "#2196f3", // Blue
  "#ffeb3b", // Yellow
];

const ROW_HEIGHT = 32;
const HALF_ROW_HEIGHT = ROW_HEIGHT / 2;
const X_SPACING = 20;
const CIRCLE_RADIUS = 5;
const PADDING_TOP = ROW_HEIGHT / 2;

const CommitTooltipContent = React.memo<{ commit: GitCommitInfo }>(
  ({ commit }) => (
    <Box style={{ maxWidth: 350 }}>
      <Text size="sm" fw={600} mb={4}>
        {commit.message}
      </Text>
      <Text size="xs" c="dimmed">
        SHA: {commit.id}
      </Text>
      <Text size="xs" c="dimmed">
        Author: {commit.author_name} &lt;{commit.author_email}&gt;
      </Text>
      <Text size="xs" c="dimmed">
        Date: {new Date(commit.timestamp * 1000).toLocaleString()}
      </Text>
      {commit.parent_ids.length > 0 && (
        <Text size="xs" c="dimmed">
          Parents: {commit.parent_ids.map((p) => p.slice(0, 7)).join(", ")}
        </Text>
      )}
      {commit.refs && commit.refs.length > 0 && (
        <Text size="xs" c="dimmed">
          Refs: {commit.refs.join(", ")}
        </Text>
      )}
    </Box>
  ),
);

interface GitGraphRowProps {
  node: GraphNode;
  isActive: boolean;
  contentPadding: number;
  onSelectCommit: (commit: GitCommitInfo) => void;
  onOpenContextMenu: (
    commit: GitCommitInfo,
    event: React.MouseEvent<HTMLDivElement>,
  ) => void;
}

const GitGraphRow = React.memo<GitGraphRowProps>(
  ({ node, isActive, contentPadding, onSelectCommit, onOpenContextMenu }) => {
    const { commit, firstLine, relativeTime } = node;
    return (
      <Tooltip
        label={<CommitTooltipContent commit={commit} />}
        position="right"
        withArrow
        multiline
        openDelay={300}
      >
        <Box
          onClick={() => onSelectCommit(commit)}
          onContextMenu={(event) => onOpenContextMenu(commit, event)}
          style={{
            height: ROW_HEIGHT,
            display: "flex",
            alignItems: "center",
            paddingLeft: contentPadding,
            cursor: "pointer",
            backgroundColor: isActive
              ? "var(--mantine-color-blue-light)"
              : "transparent",
            borderBottom: "0px solid var(--mantine-color-default-border)",
            contentVisibility: "auto",
            containIntrinsicSize: `auto ${ROW_HEIGHT}px`,
          }}
        >
          <Group
            gap="xs"
            wrap="nowrap"
            style={{ width: "100%", overflow: "hidden" }}
          >
            <Text
              size="xs"
              c="dimmed"
              style={{ fontFamily: "monospace", minWidth: 60 }}
            >
              {commit.short_id}
            </Text>

            {commit.refs && commit.refs.length > 0 && (
              <Group gap={4} wrap="nowrap">
                {commit.refs.map((ref) => (
                  <Badge
                    key={ref}
                    size="xs"
                    variant="filled"
                    color="yellow"
                    style={{ textTransform: "none" }}
                  >
                    {ref}
                  </Badge>
                ))}
              </Group>
            )}

            <Text size="sm" truncate style={{ flex: 1 }}>
              {firstLine}
            </Text>

            <Text size="xs" c="dimmed" style={{ minWidth: 100 }} truncate>
              {commit.author_name}
            </Text>

            <Text size="xs" c="dimmed" style={{ minWidth: 80 }} ta="right">
              {relativeTime}
            </Text>
          </Group>
        </Box>
      </Tooltip>
    );
  },
);

export const GitGraph: React.FC<GitGraphProps> = React.memo(({
  commits,
  onSelectCommit,
  activeCommitId,
  onCheckoutCommit,
  onCherryPick,
  onRevertCommit,
}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    commit: GitCommitInfo;
    x: number;
    y: number;
  } | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    },
    [],
  );

  const { nodes, regularEdges, mergeEdges, height, maxLane } = useMemo(() => {
    const nodes: GraphNode[] = new Array(commits.length);
    const regularEdges: GraphEdgePath[] = [];
    const mergeEdges: GraphEdgePath[] = [];

    const lanes: (string | null)[] = [];
    const nodeMap = new Map<string, GraphNode>();
    let computedMaxLane = 0;

    for (let index = 0; index < commits.length; index++) {
      const commit = commits[index];
      let laneIndex = lanes.indexOf(commit.id);

      if (laneIndex !== -1) {
        lanes[laneIndex] = null;
      } else {
        let freeSlot = lanes.indexOf(null);
        if (freeSlot === -1) {
          lanes.push(null);
          freeSlot = lanes.length - 1;
        }
        laneIndex = freeSlot;
      }

      if (laneIndex > computedMaxLane) {
        computedMaxLane = laneIndex;
      }

      const color = LANES_COLORS[laneIndex % LANES_COLORS.length];
      const x = laneIndex * X_SPACING + X_SPACING / 2;
      const y = index * ROW_HEIGHT + PADDING_TOP;
      const newlineIdx = commit.message.indexOf("\n");
      const firstLine =
        newlineIdx === -1 ? commit.message : commit.message.slice(0, newlineIdx);
      const relativeTime = formatDistanceToNow(
        new Date(commit.timestamp * 1000),
        { addSuffix: true },
      );

      const node: GraphNode = {
        commit,
        firstLine,
        relativeTime,
        x,
        y,
        color,
        lane: laneIndex,
      };
      nodes[index] = node;
      nodeMap.set(commit.id, node);

      const parentIds = commit.parent_ids;
      if (parentIds.length > 0) {
        lanes[laneIndex] = parentIds[0];
      }

      // Track merge parents in separate lanes
      for (let i = 1; i < parentIds.length; i++) {
        const pId = parentIds[i];
        if (lanes.indexOf(pId) === -1) {
          const freeSlot = lanes.indexOf(null);
          if (freeSlot === -1) {
            lanes.push(pId);
          } else {
            lanes[freeSlot] = pId;
          }
        }
      }
    }

    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      const parentIds = node.commit.parent_ids;
      for (let pidIndex = 0; pidIndex < parentIds.length; pidIndex++) {
        const parentNode = nodeMap.get(parentIds[pidIndex]);
        const isMerge = pidIndex > 0;
        const p2x = parentNode ? parentNode.x : node.x;
        const p2y = parentNode ? parentNode.y : node.y + ROW_HEIGHT;
        const d = `M ${node.x} ${node.y} C ${node.x} ${node.y + HALF_ROW_HEIGHT}, ${p2x} ${p2y - HALF_ROW_HEIGHT}, ${p2x} ${p2y}`;

        if (parentNode && isMerge) {
          mergeEdges.push({ d, color: parentNode.color });
        } else {
          regularEdges.push({ d, color: node.color });
        }
      }
    }

    return {
      nodes,
      regularEdges,
      mergeEdges,
      height: commits.length * ROW_HEIGHT,
      maxLane: computedMaxLane,
    };
  }, [commits]);

  const contentPadding = (maxLane + 1) * X_SPACING + 10;

  const handleCopySha = useCallback(async (id: string) => {
    try {
      await navigator.clipboard.writeText(id);
      setCopiedId(id);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedId(null);
        copyTimerRef.current = null;
      }, 2000);
    } catch {
      // Ignore clipboard write denial
    }
  }, []);

  const handleOpenContextMenu = useCallback(
    (commit: GitCommitInfo, event: React.MouseEvent<HTMLDivElement>) => {
      event.preventDefault();
      setContextMenu({ commit, x: event.clientX, y: event.clientY });
    },
    [],
  );

  const handleCloseContextMenu = useCallback(() => {
    setContextMenu(null);
  }, []);

  const menuCommit = contextMenu?.commit ?? null;

  return (
    <Box
      style={{
        height: "100%",
        overflow: "auto",
        position: "relative",
        fontFamily: "monospace",
      }}
    >
      <svg
        width="100%"
        height={height}
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          pointerEvents: "none",
          minWidth: 200,
        }}
      >
        {/* Draw non-merge edges first, then merge edges on top */}
        {regularEdges.map((edge, i) => (
          <path
            key={`edge-${i}`}
            d={edge.d}
            stroke={edge.color}
            strokeWidth="2"
            fill="none"
            opacity={0.6}
          />
        ))}
        {mergeEdges.map((edge, i) => (
          <path
            key={`merge-edge-${i}`}
            d={edge.d}
            stroke={edge.color}
            strokeWidth="2"
            strokeDasharray="4,2"
            fill="none"
            opacity={0.8}
          />
        ))}
        {nodes.map((node) => (
          <circle
            key={`node-${node.commit.id}`}
            cx={node.x}
            cy={node.y}
            r={CIRCLE_RADIUS}
            fill={node.color}
            stroke="#fff"
            strokeWidth="1"
          />
        ))}
      </svg>

      <Box style={{ position: "relative", width: "100%" }}>
        {nodes.map((node) => (
          <GitGraphRow
            key={node.commit.id}
            node={node}
            isActive={activeCommitId === node.commit.id}
            contentPadding={contentPadding}
            onSelectCommit={onSelectCommit}
            onOpenContextMenu={handleOpenContextMenu}
          />
        ))}
      </Box>

      <Menu
        shadow="md"
        width={200}
        position="bottom-start"
        opened={Boolean(menuCommit)}
        onClose={handleCloseContextMenu}
      >
        <Menu.Target>
          <Box
            aria-hidden="true"
            style={{
              position: "fixed",
              left: contextMenu?.x ?? 0,
              top: contextMenu?.y ?? 0,
              width: 1,
              height: 1,
              pointerEvents: "none",
            }}
          />
        </Menu.Target>
        {menuCommit && (
          <Menu.Dropdown>
            <Menu.Label>Commit Actions</Menu.Label>
            <Menu.Item
              leftSection={
                copiedId === menuCommit.id ? (
                  <FontAwesomeIcon icon={faCheck} />
                ) : (
                  <FontAwesomeIcon icon={faCopy} />
                )
              }
              onClick={() => void handleCopySha(menuCommit.id)}
            >
              {copiedId === menuCommit.id ? "Copied!" : "Copy SHA"}
            </Menu.Item>
            {onCheckoutCommit && (
              <Menu.Item
                leftSection={<FontAwesomeIcon icon={faCodeBranch} />}
                onClick={() => {
                  handleCloseContextMenu();
                  onCheckoutCommit(menuCommit.id);
                }}
              >
                Checkout this commit
              </Menu.Item>
            )}
            {onCherryPick && (
              <Menu.Item
                leftSection={<FontAwesomeIcon icon={faCheck} />}
                onClick={() => {
                  handleCloseContextMenu();
                  onCherryPick(menuCommit.id);
                }}
              >
                Cherry-pick
              </Menu.Item>
            )}
            {onRevertCommit && (
              <Menu.Item
                leftSection={<FontAwesomeIcon icon={faUndo} />}
                onClick={() => {
                  handleCloseContextMenu();
                  onRevertCommit(menuCommit.id);
                }}
                color="red"
              >
                Revert this commit
              </Menu.Item>
            )}
          </Menu.Dropdown>
        )}
      </Menu>
    </Box>
  );
});
