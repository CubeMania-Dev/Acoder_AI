;;(acode => {
	const MODELS = [
		{ id: "qwen/qwen3-4b:free", name: "Qwen 3 (free)" },
		{ id: "qwen/qwen3-coder-plus", name: "Qwen 3 Coder Plus" },
		{ id: "deepseek/deepseek-v3.2", name: "DeepSeek 3.2" },
		{ id: "deepseek/deepseek-r1-0528:free", name: "DeepSeek r1 (free)" },
		{ id: "openai/gpt-5.2", name: "GPT-5.2" },
		{ id: "openai/gpt-5.1-codex", name: "GPT-5.1 Codex" },
		{ id: "anthropic/claude-sonnet-4.5", name: "Claude Sonnet 4.5" },
		{ id: "anthropic/claude-opus-4.5", name: "Claude Opus 4.5" },
		{ id: "allenai/molmo-2-8b:free", name: "Molmo 2 (free)" },
		{ id: "mistralai/mistral-7b-instruct:free", name: "Mistral (free)" },
	]

	const INSTRUCTIONS = {
		system: "Eres un asistente de IA especializado en programación. Responde con precisión y claridad.",
		default: "Responde de forma profesional y directa.",
		debug: "Analiza el código. Formato: ERROR → LÍNEA → CAUSA → SOLUCIÓN.",
		explain: "Explica el código línea por línea. Incluye sección MEJORAS.",
		code: "Responde ÚNICAMENTE con código, sin explicaciones, sin comentarios, sin texto adicional. Solo código puro.",
	}

	class AcoderAI {
		constructor(container, baseUrl) {
			this.container = container
			this.baseUrl = baseUrl
			this.messages = []
			this.apiKey = localStorage.getItem("acoder_api_key") || ""
			this.model = localStorage.getItem("acoder_model") || MODELS[0].id
			this.mode = "default"
			this.md = null
			this.hljs = null
			this.isGenerating = false
			this.abortController = null

			this.loadScripts()
			this.render()
		}

		loadScripts() {
			const loadScript = (src, callback) => {
				const script = document.createElement("script")
				script.src = this.baseUrl + src
				script.onload = callback
				script.onerror = () => console.error(`Failed to load: ${src}`)
				document.head.appendChild(script)
			}

			const style = document.createElement("link")
			style.rel = "stylesheet"
			style.href = this.baseUrl + "styles.css"
			document.head.appendChild(style)

			const font = document.createElement("style")
			font.textContent = `@font-face{font-family:MaterialSymbols;src:url(${this.baseUrl}assets/MaterialSymbols.woff2);}`
			document.head.appendChild(font)

			loadScript("lib/markdown-it.js", () => {
				this.md = window.markdownit()
				loadScript("lib/highlight.js", () => {
					this.hljs = window.hljs
				})
			})
		}

		render() {
			this.container.innerHTML = ""
			this.container.className = "chatbot-container"
			this.container.appendChild(this.createHeader())
			this.messageBox = this.createMessageBox()
			this.container.appendChild(this.messageBox)
			this.sendButton = this.createInput()
			this.container.appendChild(this.sendButton)
			this.setupEventDelegation()
		}

		elem(tag, className = "", html = "") {
			const el = document.createElement(tag)
			if (className) el.className = className
			if (html) el.innerHTML = html
			return el
		}

		createHeader() {
			const header = this.elem("div")
			header.id = "chatbot_header"

			const settings = this.elem("span", "acoder_icon", "settings")
			settings.onclick = () => this.showModal("settings")

			const title = this.elem("h2", "", "AI Assistant")

			const newChat = this.elem("span", "acoder_icon", "chat")
			newChat.onclick = () => this.newChat()

			header.append(settings, title, newChat)
			return header
		}

		createMessageBox() {
			const box = this.elem("div", "scroll")
			box.id = "message_box"
			box.innerHTML = `<div class="empty-state"><img src="${this.baseUrl}assets/icons/logo_filled.svg"><p>Ask me anything</p></div>`
			return box
		}

		createInput() {
			const box = this.elem("div")
			box.id = "prompt_box"

			const toolbar = this.elem("div")
			toolbar.id = "prompt_toolbar"

			const modelBtn = this.elem("button", "", `Model <span class='acoder_icon'>expand_more</span>`)
			modelBtn.onclick = () => this.showModal("model")
			toolbar.appendChild(modelBtn)
			toolbar.appendChild(this.elem("span", "separator"))

			const modes = [
				{ mode: "debug", icon: "bug_report" },
				{ mode: "explain", icon: "psychology" },
				{ mode: "code", icon: "code" },
			]

			modes.forEach(({ mode, icon }) => {
				const btn = this.elem("button", "", `${mode[0].toUpperCase() + mode.slice(1)} <span class='acoder_icon'>${icon}</span>`)
				btn.dataset.mode = mode
				btn.onclick = () => this.toggleMode(mode)
				toolbar.appendChild(btn)
			})

			this.input = this.elem("textarea")
			this.input.id = "prompt"
			this.input.placeholder = "Type your message..."

			this.sendBtn = this.elem("button", "", "<span class='acoder_icon'>send</span>")
			this.sendBtn.id = "send"
			this.sendBtn.onclick = () => {
				if (this.isGenerating) {
					this.stopGeneration()
				} else {
					this.send()
				}
			}

			box.append(toolbar, this.input, this.sendBtn)
			return box
		}

		toggleMode(mode) {
			this.mode = this.mode === mode ? "default" : mode
			document.querySelectorAll("[data-mode]").forEach(btn =>
				btn.classList.toggle("active", btn.dataset.mode === this.mode)
			)
		}

		newChat() {
			if (this.messages.length && !confirm("Start new conversation?")) return
			this.messages = []
			this.mode = "default"
			document.querySelectorAll("[data-mode]").forEach(btn => btn.classList.remove("active"))
			this.messageBox.innerHTML = `<div class="empty-state"><img src="${this.baseUrl}assets/icons/logo_filled.svg"><p>Ask me anything</p></div>`
		}

		addMessage(msg) {
			this.messageBox.querySelector(".empty-state")?.remove()

			const div = this.elem("div", `message ${msg.role}`)

			const content = this.elem("div")
			content.innerHTML = this.formatMessage(msg.content, msg.role)
			div.appendChild(content)

			if (msg.context) {
				const icon = msg.context.selected ? "text_select_jump_to_beginning" : "description"
				const text = msg.context.selected ? "Selection" : msg.context.file
				div.appendChild(this.elem("div", "context", `<span class='acoder_icon'>${icon}</span>${text}`))
			}

			this.messageBox.appendChild(div)
			this.messageBox.scrollTop = this.messageBox.scrollHeight
		}

		formatMessage(content, role) {
			if (role === "user" || !this.md || !this.hljs) return content

			const html = this.md.render(content)
			const doc = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html")

			doc.querySelectorAll("pre code").forEach(codeEl => {
				const lang = codeEl.className.match(/language-(\w+)/)?.[1] || "plaintext"
				try {
					const highlighted = this.hljs.highlight(codeEl.textContent, { language: lang, ignoreIllegals: true })
					codeEl.innerHTML = highlighted.value
					codeEl.className = `hljs language-${lang}`
				} catch {
					codeEl.className = `hljs language-${lang}`
				}

				const preEl = codeEl.parentElement
				
				const wrapper = this.elem("div", "code-block")

				const copyBtn = this.elem("button", "code-btn copy-btn", "<span class='acoder_icon'>content_copy</span>Copy")
				const insertBtn = this.elem("button", "code-btn insert-btn", "<span class='acoder_icon'>insert_drive_file</span>Insert")

				const buttons = this.elem("div", "code-buttons")
				buttons.append(copyBtn, insertBtn)

				wrapper.append(preEl.cloneNode(true), buttons)
				preEl.replaceWith(wrapper)
			})

			return doc.body.innerHTML
		}

		setupEventDelegation() {
			this.messageBox.addEventListener("click", e => {
				const codeBtn = e.target.closest(".code-btn")
				if (codeBtn) {
					const codeBlock = codeBtn.closest(".code-block")
					const codeText = codeBlock.querySelector("code").textContent

					if (codeBtn.classList.contains("copy-btn")) {
						navigator.clipboard.writeText(codeText).then(() => {
							codeBtn.innerHTML = "<span class='acoder_icon'>check</span>Copied"
							setTimeout(() => {
								codeBtn.innerHTML = "<span class='acoder_icon'>content_copy</span>Copy"
							}, 2000)
						})
					}

					if (codeBtn.classList.contains("insert-btn")) {
						try {
							const editor = editorManager.editor
							editor.insert(codeText)
						} catch (err) {
							console.error("Insert error:", err)
						}
					}
					return
				}

				const errorBtn = e.target.closest(".error-retry")
				if (errorBtn) {
					const errorMsg = errorBtn.closest(".message.error")
					errorMsg?.remove()
					this.send()
				}
			})
		}

		getContext() {
			const editor = editorManager?.editor
			if (!editor) return { text: "", file: "Unknown", selected: false }

			const selected = editor.getSelectedText?.() || ""
			const file = editorManager.activeFile?.name || "Unknown"

			return selected
				? { text: selected, file, selected: true }
				: { text: editor.getValue?.() || "", file, selected: false }
		}

		addErrorMessage(type, message) {
			const div = this.elem("div", `message error`)
			
			const content = this.elem("div")
			content.textContent = message
			div.appendChild(content)

			const retry = this.elem("button", "error-retry", "<span class='acoder_icon'>refresh</span>")
			div.appendChild(retry)

			this.messageBox.appendChild(div)
			this.messageBox.scrollTop = this.messageBox.scrollHeight
		}

		async send() {
			const text = this.input.value.trim()
			if (!text) return

			const ctx = this.mode !== "default" ? this.getContext() : null
			const userMsg = {
				role: "user",
				content: text,
				timestamp: Date.now(),
				context: ctx?.text ? { file: ctx.file, selected: ctx.selected } : null,
			}

			this.messages.push(userMsg)
			this.addMessage(userMsg)
			this.input.value = ""

			const botDiv = this.elem("div", "message bot")
			const contentDiv = this.elem("div")
			botDiv.appendChild(contentDiv)

			const thinkingDiv = this.elem("div", "thinking")
			thinkingDiv.textContent = "Thinking"
			botDiv.appendChild(thinkingDiv)

			this.messageBox.appendChild(botDiv)
			this.messageBox.scrollTop = this.messageBox.scrollHeight

			this.lastRequest = { userMsg, botDiv, contentDiv, thinkingDiv }

			try {
				if (!this.apiKey) throw new Error("API key not configured")

				let system = INSTRUCTIONS.system + "\n\n" + INSTRUCTIONS[this.mode]
				if (this.mode !== "default" && ctx?.text) {
					system += `\n\nARCHIVO: ${ctx.file}\n\n`
					system += ctx.selected
						? `SELECCIÓN:\n\`\`\`\n${ctx.text}\n\`\`\``
						: `CONTENIDO:\n\`\`\`\n${ctx.text}\n\`\`\``
				}

				const body = {
					model: this.model,
					messages: [
						{ role: "system", content: system },
						...this.messages.map(m => ({
							role: m.role,
							content: m.content,
						})),
					],
					max_tokens: 2000,
					temperature: 0.7,
					stream: true,
				}

				const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
					method: "POST",
					headers: {
						"Content-Type": "application/json",
						Authorization: `Bearer ${this.apiKey}`,
						"HTTP-Referer": "https://acode.app",
						"X-Title": "Acode AI",
					},
					body: JSON.stringify(body),
				})

				if (res.status === 402) {
					thinkingDiv.remove()
					this.messages.pop()
					botDiv.remove()
					this.addErrorMessage("insufficient", "Insufficient credits")
					return
				}

				if (res.status === 429) {
					thinkingDiv.remove()
					this.messages.pop()
					botDiv.remove()
					this.addErrorMessage("limit", "Rate limit exceeded")
					return
				}

				if (!res.ok) {
					const error = await res.json().catch(() => ({}))
					throw new Error(error.error?.message || res.statusText)
				}

				let fullContent = ""
				const reader = res.body.getReader()
				const decoder = new TextDecoder()

				while (true) {
					const { done, value } = await reader.read()
					if (done) break

					const chunk = decoder.decode(value)
					const lines = chunk.split("\n")

					lines.forEach(line => {
						if (line.startsWith("data: ")) {
							const json = line.slice(6)
							if (json === "[DONE]") return

							try {
								const data = JSON.parse(json)
								const token = data.choices[0]?.delta?.content || ""
								fullContent += token
								contentDiv.innerHTML = this.formatMessage(fullContent, "assistant")
								this.messageBox.scrollTop = this.messageBox.scrollHeight
							} catch (e) {
								console.error("Parse error:", e)
							}
						}
					})
				}

				thinkingDiv.remove()

				this.messages.push({
					role: "assistant",
					content: fullContent,
					timestamp: Date.now(),
				})

				this.messageBox.scrollTop = this.messageBox.scrollHeight
			} catch (error) {
				thinkingDiv.remove()
				this.messages.pop()
				botDiv.remove()
				this.addErrorMessage("error", "An error occurred")
			}
		}

		showModal(type) {
			const modal = this.elem("div")
			modal.id = "acoder_modal"

			const content = this.elem("div", "modal-content")
			content.appendChild(this.elem("h3", "", type === "settings" ? "Settings" : "Select Model"))

			if (type === "settings") {
				content.appendChild(this.elem("label", "", "OpenRouter API Key"))
				const input = this.elem("input", "modal-input")
				input.type = "password"
				input.value = this.apiKey
				input.placeholder = "sk-or-v1-..."
				content.appendChild(input)

				const buttons = this.elem("div", "modal-buttons")
				const save = this.elem("button", "modal-btn save-btn", "Save")
				save.onclick = () => {
					this.apiKey = input.value.trim()
					localStorage.setItem("acoder_api_key", this.apiKey)
					modal.remove()
				}
				const cancel = this.elem("button", "modal-btn cancel-btn", "Cancel")
				cancel.onclick = () => modal.remove()
				buttons.append(save, cancel)
				content.appendChild(buttons)
			} else {
				const list = this.elem("div", "model-list")
				MODELS.forEach(m => {
					const opt = this.elem("div", "model-option")
					if (m.id === this.model) opt.classList.add("selected")

					const radio = this.elem("input")
					radio.type = "radio"
					radio.name = "model"
					radio.value = m.id
					radio.checked = m.id === this.model

					const label = this.elem("label", "", m.name)

					opt.append(radio, label)
					opt.onclick = () => {
						list.querySelectorAll(".model-option").forEach(o => o.classList.remove("selected"))
						opt.classList.add("selected")
						radio.checked = true
					}
					list.appendChild(opt)
				})
				content.appendChild(list)

				const buttons = this.elem("div", "modal-buttons")
				const confirm = this.elem("button", "modal-btn save-btn", "Confirm")
				confirm.onclick = () => {
					const selected = content.querySelector('input[name="model"]:checked')
					if (selected) {
						this.model = selected.value
						localStorage.setItem("acoder_model", this.model)
					}
					modal.remove()
				}
				const cancel = this.elem("button", "modal-btn cancel-btn", "Cancel")
				cancel.onclick = () => modal.remove()
				buttons.append(confirm, cancel)
				content.appendChild(buttons)
			}

			modal.appendChild(content)
			modal.onclick = e => e.target === modal && modal.remove()
			document.body.appendChild(modal)
		}
	}

	acode.setPluginInit("dev.acoder", baseUrl => {
		setTimeout(() => {
			acode.addIcon("acoder_icon", baseUrl + "assets/icons/logo_filled.svg")
			const sidebar = acode.require("sidebarApps")
			sidebar.remove("acoder_app")
			sidebar.add(
				"acoder_icon",
				"acoder_app",
				"Acoder",
				el => new AcoderAI(el, baseUrl),
				false,
				el => {
					const box = el.querySelector("#message_box")
					if (box) setTimeout(() => (box.scrollTop = box.scrollHeight), 50)
				}
			)
		}, 500)
	})

	acode.setPluginUnmount("dev.acoder", () => {
		acode.require("sidebarApps").remove("acoder_app")
	})
})(acode)