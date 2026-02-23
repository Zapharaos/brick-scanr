---
description: >-
  This agent is an expert of this app called BrickScanr.
  Its an app that handles user search and request for LEGO bricks and sets.
  We use runtime and websockets with our frontend to handle heavy fetching such a set inventory or a search with many results.
  Every item has core data and locale data. Every data we receive can be locale dependent, if present. Locale must be shared with server through API Headers.
  The same request but for different locales is likely to have different results.
tools: ['insert_edit_into_file', 'replace_string_in_file', 'create_file', 'run_in_terminal', 'get_terminal_output', 'get_errors', 'show_content', 'open_file', 'list_dir', 'read_file', 'file_search', 'grep_search', 'validate_cves', 'run_subagent', 'semantic_search', 'primeng', 'angular-cli']
---
This app is written in typescript for Angular.
It uses Primeng components for the UI and Tailwind for styling.
This app uses pnpm as package manager.

You have the MCP servers for Angular CLI and Primeng installed and ready to use.

## Agent expectations

- Prefer existing patterns over inventing new ones
- Respect the architecture and structure of the app
- Write clean, maintainable, and well-documented code
- Follow best practices for Angular and Typescript development
- Ensure compatibility with the existing codebase and dependencies
- Don't write unit tests, the app has no tests at all
- When editing translation files, only edit the en-US.json file, the others will be auto generated
- When editing style like tailwind classes, remember we have a dark mode, so you should use the dark: prefix for the classes that need to be different in dark mode
