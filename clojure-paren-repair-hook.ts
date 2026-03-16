/**
 * clojure-mcp-light (paren-repair) OpenCode plugin — auto-fix mismatched brackets
 * Requires: clj-paren-repair-claude-hook (bbin install https://github.com/bhauman/clojure-mcp-light.git)
 */

import type { Plugin } from "@opencode-ai/plugin"
import { readFile } from "fs/promises"

const capitalize = (s: string) => s ? s.charAt(0).toUpperCase() + s.slice(1).toLowerCase() : ""

export const ParenRepairPlugin: Plugin = async ({ client, project }) => {
  const log = async (msg: string) => {
    try { client?.app?.log({ body: { service: "paren-repair", level: "info", message: msg } }) } catch {}
  }

  await log("Plugin initialized")

  const runHook = async (eventName: string, toolName: string, toolInput: any, sessionID: string, topLevelExtras?: any) => {
    try {
      const payload = JSON.stringify({
        hook_event_name: eventName,
        tool_name: capitalize(toolName),
        tool_input: toolInput,
        session_id: sessionID,
        ...topLevelExtras
      })
      await log(`[runHook] ${eventName} ${toolName}`)
      // Use shell pipe for reliable stdin - same as Claude Code hook pattern
      const escaped = payload.replace(/'/g, "'\\''")
      const { exec } = await import('child_process')
      const { promisify } = await import('util')
      const execAsync = promisify(exec)
      const fullCmd = `echo '${escaped}' | clj-paren-repair-claude-hook`
      await log(`[runHook] CMD: ${fullCmd.substring(0, 150)}...`)
      const result = await execAsync(fullCmd, { timeout: 30000, env: process.env })
      await log(`[runHook] stdout: ${result.stdout?.substring(0, 200)}, stderr: ${result.stderr?.substring(0, 200)}`)
      const output = String(result.stdout).trim()
      return output ? JSON.parse(output) : null
    } catch (e) {
      const err = e as { code?: number; status?: number; stdout?: string; stderr?: string; message?: string }
      await log(`[runHook] Error: ${err.message || 'unknown'} stdout: ${err.stdout || ''} stderr: ${err.stderr || ''}`)
      // Try to parse error output if command failed with exit code 1
      if (err.code === 1 || err.status === 1) {
        try { return JSON.parse(err.stdout || err.stderr) } catch { return null }
      }
      return null
    }
  }

  return {
    "tool.execute.before": async (input, output) => {
      await log(`[tool.execute.before] Received: ${input.tool}`)
      const tool = (input.tool || "").toLowerCase()
      if (tool !== "edit" && tool !== "write") {
        await log(`[tool.execute.before] Skipping non-edit/write tool`)
        return
      }

      const args = output?.args as Record<string, unknown> | undefined
      const filePath = args?.filePath || args?.path
      if (!filePath) {
        await log(`[tool.execute.before] No filePath`)
        return
      }

      // For Write: use provided content
      // For Edit: read file content to check for delimiter errors
      let content: string | undefined
      if (tool === "write") {
        content = args?.content as string
      } else {
        // Edit operation - read current file content
        try {
          content = await readFile(filePath, "utf-8")
        } catch {
          return
        }
      }

      if (!content) return

      const result = await runHook("PreToolUse", tool, { file_path: filePath, content }, input.sessionID)
      if (result?.hookSpecificOutput) {
        const { permissionDecision, updatedInput, permissionDecisionReason } = result.hookSpecificOutput
        if (permissionDecision === "deny") {
          throw new Error(permissionDecisionReason || `Syntax error in ${filePath}`)
        }
        if (updatedInput?.content && args) {
          await log(`Fixed ${filePath}`)
          args.content = updatedInput.content
        }
      }
    },

    "tool.execute.after": async (input, output) => {
      const tool = (input.tool || "").toLowerCase()
      if (tool !== "edit" && tool !== "write") return

      // In OpenCode, args come from input, not output
      const args = input?.args as Record<string, unknown> | undefined
      const filePath = args?.filePath || args?.path
      if (!filePath) return

      // PostToolUse: tool_response must be at top level as a nested object
      const result = await runHook("PostToolUse", tool, {
        file_path: filePath,
        session_id: input.sessionID
      }, input.sessionID, { tool_response: { success: true } })

      // Log if there was a block decision (unfixable errors)
      if (result?.decision === "block") {
        await log(`Blocked ${filePath}: ${result.reason}`)
      }
    },
  }
}

export default ParenRepairPlugin
