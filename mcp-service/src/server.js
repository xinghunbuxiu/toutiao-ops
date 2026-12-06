#!/usr/bin/env node

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { runCli, toMcpResult } from "./cli.js";

const server = new McpServer({
  name: "toutiao-ops",
  version: "0.1.0"
});

const accountSchema = z.string().min(1).max(40).regex(/^[a-zA-Z0-9_-]+$/).default("default");
const pageSchema = z.number().int().min(1).max(100).default(1);

function registerReadTool(name, description, schema, buildArgs, options = {}) {
  server.tool(name, description, schema, async (input) => {
    const response = await runCli(buildArgs(input), {
      account: options.noAccount ? false : input.account
    });
    return toMcpResult(response.result);
  });
}

registerReadTool(
  "toutiao_accounts_list",
  "List locally configured Toutiao creator accounts. Does not expose browser cookies or credentials.",
  {},
  () => ["auth", "list"],
  { noAccount: true }
);

registerReadTool(
  "toutiao_auth_check",
  "Check whether the selected local Toutiao creator account is logged in.",
  { account: accountSchema },
  () => ["auth", "check"]
);

registerReadTool(
  "toutiao_get_inspiration",
  "Read creator activities or platform hot topics for editorial research.",
  {
    account: accountSchema,
    type: z.enum(["activity", "hotspot"]).default("hotspot")
  },
  ({ type }) => ["inspiration", "--type", type]
);

registerReadTool(
  "toutiao_list_content",
  "List published works for the selected account.",
  {
    account: accountSchema,
    type: z.enum(["article", "video", "weitoutiao", "all"]).default("all"),
    status: z.enum(["published", "reviewing", "rejected"]).default("published"),
    page: pageSchema,
    limit: z.number().int().min(1).max(100).default(20)
  },
  ({ type, status, page, limit }) => [
    "content", "list", "--type", type, "--status", status,
    "--page", page, "--limit", limit
  ]
);

registerReadTool(
  "toutiao_list_comments",
  "Read comments for the selected account. This tool never replies to or likes comments.",
  {
    account: accountSchema,
    articleId: z.string().max(100).optional(),
    page: pageSchema,
    withReplies: z.boolean().default(false)
  },
  ({ articleId, page, withReplies }) => {
    const args = ["comment", "list", "--page", page];
    if (articleId) args.push("--article-id", articleId);
    if (withReplies) args.push("--with-replies");
    return args;
  }
);

registerReadTool(
  "toutiao_analytics_works",
  "Read work performance analytics for the selected account.",
  {
    account: accountSchema,
    period: z.enum(["7d", "30d"]).default("7d"),
    type: z.enum(["all", "article", "video", "weitoutiao"]).default("all")
  },
  ({ period, type }) => ["analytics", "works", "--period", period, "--type", type]
);

registerReadTool(
  "toutiao_analytics_fans",
  "Read follower demographics and preference analytics for the selected account.",
  { account: accountSchema },
  () => ["analytics", "fans"]
);

registerReadTool(
  "toutiao_analytics_income",
  "Read creator income analytics for the selected account.",
  {
    account: accountSchema,
    period: z.enum(["7d", "30d"]).default("7d"),
    type: z.enum(["all", "article", "video"]).default("all")
  },
  ({ period, type }) => ["analytics", "income", "--period", period, "--type", type]
);

registerReadTool(
  "toutiao_analytics_content_detail",
  "Read detailed analytics for one work item.",
  {
    account: accountSchema,
    contentId: z.string().min(1).max(100),
    contentType: z.enum(["2", "3"]).default("2")
  },
  ({ contentId, contentType }) => [
    "analytics", "content-detail", "--content-id", contentId,
    "--content-type", contentType
  ]
);

// These tools only save a draft to the platform's draft area. They do not
// invoke the public publish action. The creator must review and publish manually.
server.tool(
  "toutiao_stage_article_draft",
  "Create a platform draft article for human review. It is NOT publicly published. The creator must inspect it in Toutiao Creator Center and manually click Publish.",
  {
    account: accountSchema,
    title: z.string().min(2).max(30),
    content: z.string().min(1).max(100000),
    cover: z.string().min(1).max(2048),
    format: z.enum(["text", "markdown"]).default("markdown"),
    coverMode: z.enum(["single", "triple", "none"]).default("single"),
    firstPublish: z.boolean().default(false),
    declaration: z.string().max(300).optional()
  },
  async ({ account, title, content, cover, format, coverMode, firstPublish, declaration }) => {
    const args = [
      "publish", "article", "--title", title, "--content", content,
      "--cover", cover, "--format", format, "--cover-mode", coverMode, "--draft"
    ];
    if (firstPublish) args.push("--first-publish");
    if (declaration) args.push("--declaration", declaration);
    const response = await runCli(args, { account });
    return toMcpResult({
      status: "draft_submitted_for_human_review",
      publiclyPublished: false,
      nextStep: "Open Toutiao Creator Center, inspect the saved draft, and manually publish only after approval.",
      cliResult: response.result
    });
  }
);

server.tool(
  "toutiao_stage_video_draft",
  "Upload a video as a platform draft for human review. It is NOT publicly published. The creator must inspect and manually publish in Toutiao Creator Center.",
  {
    account: accountSchema,
    title: z.string().min(1).max(80),
    file: z.string().min(1).max(2048),
    topic: z.string().max(100).optional(),
    cover: z.string().max(2048).optional(),
    description: z.string().max(5000).optional(),
    visibility: z.enum(["public", "fans", "private"]).default("public"),
    declaration: z.string().max(300).optional()
  },
  async ({ account, title, file, topic, cover, description, visibility, declaration }) => {
    const args = ["publish", "video", "--title", title, "--file", file, "--visibility", visibility, "--draft"];
    if (topic) args.push("--topic", topic);
    if (cover) args.push("--cover", cover);
    if (description) args.push("--description", description);
    if (declaration) args.push("--declaration", declaration);
    const response = await runCli(args, { account });
    return toMcpResult({
      status: "draft_submitted_for_human_review",
      publiclyPublished: false,
      nextStep: "Open Toutiao Creator Center, inspect the saved video draft and settings, then manually publish if approved.",
      cliResult: response.result
    });
  }
);

server.tool(
  "toutiao_stage_weitoutiao_draft",
  "Save a Weitoutiao post as a platform draft for human review. It is NOT publicly published. The creator must manually publish it.",
  {
    account: accountSchema,
    content: z.string().min(1).max(10000),
    images: z.array(z.string().min(1).max(2048)).max(9).default([]),
    topic: z.string().max(100).optional(),
    firstPublish: z.boolean().default(false),
    declaration: z.string().max(300).optional()
  },
  async ({ account, content, images, topic, firstPublish, declaration }) => {
    const args = ["publish", "weitoutiao", "--content", content, "--draft"];
    if (images.length) args.push("--images", images.join(","));
    if (topic) args.push("--topic", topic);
    if (firstPublish) args.push("--first-publish");
    if (declaration) args.push("--declaration", declaration);
    const response = await runCli(args, { account });
    return toMcpResult({
      status: "draft_submitted_for_human_review",
      publiclyPublished: false,
      nextStep: "Open Toutiao Creator Center, inspect the saved Weitoutiao draft, and manually publish only after approval.",
      cliResult: response.result
    });
  }
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((error) => {
  // stdout is reserved for MCP JSON-RPC messages.
  console.error("[toutiao-ops-mcp] fatal:", error);
  process.exitCode = 1;
});
