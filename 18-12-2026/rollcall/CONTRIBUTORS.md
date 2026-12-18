# Contributors

## Team
- ______________
- ______________

## Built with
- **Claude Code (Anthropic)**: AI coding assistant that wrote most of the code, before and during the event: the coordination engine, the Vienna map and routing, the phones, the Percept-1 voice calls, the live screen, the tests and the pitch material.
- **Grok Build (xAI)**: AI coding agent used during the event. It added the phrases our testers used to the word rules, with 9 new test situations (Vienna went from 57 to 66), and it committed and pushed our work. See [GROK-BUILD.md](GROK-BUILD.md).
- **Grok (xAI)**: the language model ROLLCALL uses to understand callers when `XAI_API_KEY` is set (`brain.mjs`). Without a key, simple word rules take over.
- **Mazed Percept-1**: the voice and camera model the callers talk to.
- **OpenStreetMap**: map data © OpenStreetMap contributors, Open Database License.
- **LiveKit**: the rooms the voice calls run in.
