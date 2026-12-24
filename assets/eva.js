/*
 * Base compartilhada da LP e do Diagnóstico (mesmo domínio):
 * configuração dos formulários da AC, envio ao serviço da Eva no GCP,
 * UTMs da sessão e o registro local de que a pessoa já se cadastrou.
 *
 * `?teste=1` na URL liga o modo teste: valida e mostra os estados, mas não envia nada.
 */
(function () {
  // raiz do site, a partir do endereço deste script (funciona no domínio e na prévia do github.io)
  var RAIZ = new URL('..', (document.currentScript && document.currentScript.src) || location.href).href;
  var CONFIG = {
    endpoint: 'https://eva-formularios-386744499912.southamerica-east1.run.app/enviar',
    // formulário A #13 "LP Luto no trabalho" (lista 9, tag 84)
    cadastro: { f: '13' },
    // formulário B #15 "Diagnóstico de parentalidade" (lista 9, tag 85)
    diagnostico: { f: '15' },
    // formulário #20 "LP Parentalidade 2027" (lista 9, tag 100; automação 50 cria o negócio). Usado no cadastro do diagnóstico
    // desde 09/12 (pedido da Mariana: o diagnóstico entrega o e-book Parentalidade 2027, não mais o do luto)
    cadastroParentalidade: { f: '20' },
    pdfParentalidadeUrl: 'https://parentalidade2027.evamaternidade.com.br/assets/doc/parentalidade-2027-o-que-muda-para-as-empresas.pdf',
    // formulário 12 "Indique sua empresa" (pipeline 3, etapa 25)
    indicacao: { f: '12' },
    // PDF otimizado entregue pelo time da Eva
    pdfUrl: RAIZ + 'assets/doc/quando-o-luto-chega-ao-trabalho.pdf',
    diagnosticoUrl: RAIZ + 'diagnostico/',
    lpUrl: 'https://lutoparental.evamaternidade.com.br/'
  };

  // campos da AC
  var CAMPOS = {
    empresa: 'field[49]', porte: 'field[50]', cargo: 'field[51]',
    indNome: 'field[59]', indEmail: 'field[60]', podeCitar: 'field[63]', contexto: 'field[64]',
    diagTotal: 'field[70]', diagFaixa: 'field[71]',
    diagB: ['field[72]', 'field[73]', 'field[74]', 'field[75]', 'field[76]', 'field[77]'],
    diagMenor: 'field[78]', diagItens: 'field[79]', diagData: 'field[80]'
  };
  var UTM_CAMPOS = { utm_source: 'field[28]', utm_medium: 'field[26]', utm_campaign: 'field[27]', utm_content: 'field[57]' };

  var teste = /[?&]teste=1/.test(location.search);

  function guarda(tipo) {
    try { return window[tipo]; } catch (e) { return null; }
  }
  function ler(tipo, chave) {
    var s = guarda(tipo);
    try { return s ? JSON.parse(s.getItem(chave)) : null; } catch (e) { return null; }
  }
  function gravar(tipo, chave, valor) {
    var s = guarda(tipo);
    try { if (s) s.setItem(chave, JSON.stringify(valor)); } catch (e) { /* sem storage */ }
  }

  // UTMs da URL, guardadas na sessão para sobreviver à navegação LP → diagnóstico
  var utms = (function () {
    var KEY = 'evalp_utms';
    var atual = ler('sessionStorage', KEY) || {};
    var qs = new URLSearchParams(location.search), novas = {};
    Object.keys(UTM_CAMPOS).forEach(function (k) {
      var v = (qs.get(k) || '').trim();
      if (v) novas[k] = v.slice(0, 200);
    });
    if (Object.keys(novas).length) atual = novas;
    gravar('sessionStorage', KEY, atual);
    return atual;
  })();

  // cadastro feito neste aparelho (só nome, e-mail e empresa; nunca vai para URL)
  var KEY_CAD = 'evalp_cadastro_v1';
  function cadastro() { var c = ler('localStorage', KEY_CAD); return c && c.email ? c : null; }
  function salvarCadastro(c) { gravar('localStorage', KEY_CAD, c); }

  // um envio por vez
  var fila = Promise.resolve();
  // Envio ao serviço eva-formularios (GCP), que substituiu a ActiveCampaign em 12/2026.
  // Resolve só com a gravação confirmada. Os nomes dos campos continuam os da AC.
  var ultimoEnvio = { corpo: '', id: '' };
  function enviarAoServico(pares, limite) {
    var corpo = new URLSearchParams(pares);
    // mesmo preenchimento, mesmo id: tentar de novo não cria outro lead
    if (corpo.toString() !== ultimoEnvio.corpo) {
      ultimoEnvio = { corpo: corpo.toString(), id: window.crypto && crypto.randomUUID ? crypto.randomUUID() : '' };
    }
    corpo.append('envio_id', ultimoEnvio.id);
    corpo.append('pagina', location.origin + location.pathname);
    return new Promise(function (ok, falha) {
      setTimeout(function () { falha(new Error('tempo')); }, limite);
      fetch(CONFIG.endpoint, { method: 'POST', body: corpo, keepalive: true }).then(function (r) {
        if (r.ok) ok(); else falha(new Error('servidor ' + r.status));
      }, function () { falha(new Error('rede')); });
    });
  }

  function enviar(form, pares, opcoes) {
    opcoes = opcoes || {};
    var cfg = CONFIG[form];
    var extras = Object.keys(utms).filter(function (k) { return !(opcoes.utm && opcoes.utm[k]); })
      .map(function (k) { return [UTM_CAMPOS[k], utms[k]]; });
    if (opcoes.utm) Object.keys(opcoes.utm).forEach(function (k) { extras.push([UTM_CAMPOS[k], opcoes.utm[k]]); });
    var todos = pares.concat(extras);

    var tarefa = function () {
      return new Promise(function (ok, falha) {
        if (teste) {
          if (window.console) console.info('[eva] modo teste, nada enviado (' + form + '):', todos);
          setTimeout(ok, 500);
          return;
        }
        if (!cfg || !cfg.f) { falha(new Error('config')); return; }
        enviarAoServico([['f', cfg.f]].concat(todos), 15000).then(ok, falha);
      });
    };
    var r = fila.then(tarefa, tarefa);
    fila = r.catch(function () {});
    return r;
  }

  function telefone(v) { var d = String(v || '').replace(/\D/g, ''); return d.length >= 10 ? '+55' + d : ''; }
  function mascaraTel(input) {
    input.addEventListener('input', function () {
      var d = input.value.replace(/\D/g, '').slice(0, 11), r = d;
      if (d.length > 2) r = '(' + d.slice(0, 2) + ') ' + d.slice(2);
      if (d.length > 6) r = '(' + d.slice(0, 2) + ') ' + d.slice(2, d.length - 4) + '-' + d.slice(-4);
      input.value = r;
    });
  }

  function evento(nome, dados) {
    try {
      if (typeof window.gtag === 'function') window.gtag('event', nome, dados || {});
      (window.dataLayer = window.dataLayer || []).push(Object.assign({ event: nome }, dados || {}));
    } catch (e) { /* sem analytics */ }
  }

  window.EVA = {
    config: CONFIG, campos: CAMPOS, teste: teste, utms: utms,
    cadastro: cadastro, salvarCadastro: salvarCadastro,
    enviar: enviar, telefone: telefone, mascaraTel: mascaraTel, evento: evento,
    EMAIL_RE: /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
  };
})();
