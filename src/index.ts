import { Transform, Python } from 'codemod'; // Using abstract imports for codemod engine

export const transform: Transform<Python> = async (root) => {
  // --- 1. DETERMINISTIC: Import Renaming ---
  const imports = root.findAll('from web3.middleware import $$$IMPORTS');
  for (const imp of imports) {
    let text = imp.text();
    text = text.replace('name_to_address_middleware', 'ENSNameToAddressMiddleware');
    text = text.replace('geth_poa_middleware', 'ExtraDataToPOAMiddleware');
    imp.replace(text);
  }

  // --- 2. DETERMINISTIC: Provider API Updates ---
  root.find('WebsocketProviderV2').replace('WebSocketProvider');
  root.find('AsyncWeb3.persistent_websocket($WS)').replace('WebSocketProvider($WS)');
  
  // Safely transpose WebSocket namespaces
  const wsNamespaces = root.findAll('$W3.ws.$METHOD($$$ARGS)');
  for (const match of wsNamespaces) {
      const w3 = match.getMatch('W3')?.text();
      const method = match.getMatch('METHOD')?.text();
      const args = match.getMatch('$$$ARGS')?.text() || '';
      match.replace(`${w3}.socket.${method}(${args})`);
  }

  // --- 3. DETERMINISTIC: Type Changes & Deprecations ---
  root.find('CallOverride').replace('StateOverride');
  
  // Common v7 friction: AttributeDict is now just a dict, handling standard dict replacements if explicit casts exist.
  root.find('AttributeDict($ARGS)').replace('dict($ARGS)');

  // --- 4. AI EDGE-CASE LAYER: Custom Middleware Refactoring ---
  // Look for standard v6 middleware signature
  const middlewares = root.findAll('def $MW_NAME(make_request, w3):\n$$$BODY');
  const apiKey = process.env.NVIDIA_NIM_API_KEY;

  if (middlewares.length > 0 && apiKey) {
    for (const mw of middlewares) {
      // Idempotency check: Ensure we don't double-process
      if (mw.text().includes('Web3Middleware')) continue;

      const originalCode = mw.text();
      try {
        const response = await fetch("https://integrate.api.nvidia.com/v1/chat/completions", {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${apiKey}`
            },
            body: JSON.stringify({
                model: "meta/llama3-70b-instruct",
                messages: [{
                    role: "system",
                    content: "You are a precise Python refactoring tool. Convert the provided web3.py v6 function-based middleware into a v7 class-based Web3Middleware. Use `request_processor` or `response_processor`. Output strictly valid Python code ONLY. NO MARKDOWN. NO BACKTICKS. NO EXPLANATIONS."
                }, {
                    role: "user",
                    content: originalCode
                }],
                temperature: 0
            })
        });
        const data = await response.json();
        if (data.choices && data.choices[0]) {
            let migratedCode = data.choices[0].message.content.trim();
            // Syntax cleanup in case the AI ignored instructions
            migratedCode = migratedCode.replace(/^```python\n?/g, '').replace(/```$/g, '').trim();
            
            // Basic syntax validation (naively checking if it starts with 'class' since it's a class middleware now)
            if (migratedCode.startsWith("class ")) {
                mw.replace(migratedCode);
            } else {
                console.warn(`[AI-Fallback] AI returned invalid format, skipping transformation for ${mw.getMatch('MW_NAME')?.text()}`);
            }
        }
      } catch (e) {
        console.warn(`[AI-Fallback] Skipped custom middleware due to NIM API error: ${e}`);
      }
    }
  } else if (middlewares.length > 0) {
      console.warn("[Skip] Found custom middleware but NVIDIA_NIM_API_KEY is not set. Skipping AI fallback.");
  }

  return root;
};
export default transform;
