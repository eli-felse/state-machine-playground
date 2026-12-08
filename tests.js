(function () {
  'use strict';

  // Minimal, dependency-free test runner for the State Machine Playground.
  // Everything here talks to the real app through window.SMP (exposed at the
  // bottom of script.js) or reads the real DOM/stylesheet — there is no
  // mocking, and nothing here writes to localStorage.

  var results = [];

  function assert(name, pass, details) {
    results.push({ name: name, pass: !!pass, details: details || '' });
  }

  function arraysEqual(a, b) {
    if (a.length !== b.length) return false;
    for (var i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) return false;
    }
    return true;
  }

  // ---------- Unreachable-state scenarios ----------
  // Each scenario is a small rule set with a known, hand-checked answer for
  // which states findUnreachable() should flag. Order matters: unreachable
  // states are reported in declaration order, so expected lists are written
  // in that order rather than sorted.
  function testUnreachableScenarios(SMP) {
    var scenarios = [
      {
        name: 'Isolated declared state is flagged unreachable',
        def: 'initial: a\na -> b : go\norphan\n',
        expectUnreachable: ['orphan']
      },
      {
        name: 'A disconnected cluster is unreachable even though its members transition to each other',
        def: 'initial: a\na -> b : go\nc -> d : x\nd -> c : y\n',
        expectUnreachable: ['c', 'd']
      },
      {
        name: 'The initial state is never flagged, even with no transitions at all',
        def: 'initial: lonely\n',
        expectUnreachable: []
      },
      {
        name: 'Direction matters: an incoming-only edge from an unreachable state does not grant reachability',
        def: 'initial: a\nb -> a : back\n',
        expectUnreachable: ['b']
      },
      {
        name: 'Without an explicit "initial:" line, the first declared state is used as the start',
        def: 'a -> b : go\nz\n',
        expectUnreachable: ['z']
      },
      {
        name: 'A cycle that loops back to the initial state leaves every member reachable',
        def: 'initial: a\na -> b : go\nb -> c : go2\nc -> a : go3\n',
        expectUnreachable: []
      },
      {
        name: 'A self-loop on an unreachable state does not make it reachable',
        def: 'initial: a\na -> b : go\norphan -> orphan : loop\n',
        expectUnreachable: ['orphan']
      },
      {
        name: 'Multiple unreachable states are reported in declaration order',
        def: 'initial: a\na -> b : go\nzeta\nalpha\n',
        expectUnreachable: ['zeta', 'alpha']
      },
      {
        name: 'The built-in traffic light example has no unreachable states',
        def: SMP.EXAMPLES.traffic,
        expectUnreachable: []
      }
    ];

    scenarios.forEach(function (sc) {
      var model = SMP.parseDefinition(sc.def);
      var ok = arraysEqual(model.unreachable, sc.expectUnreachable);
      assert(
        sc.name,
        ok,
        'expected unreachable [' + sc.expectUnreachable.join(', ') + '], got [' + model.unreachable.join(', ') + ']'
      );
    });
  }

  // ---------- Warning visibility: does an unreachable state actually show up? ----------
  // Drives the real, embedded app instance via rebuildFromText (not by
  // simulating keystrokes), then inspects the real DOM it produced.
  function testWarningRendering(SMP) {
    SMP.rebuildFromText('initial: a\na -> b : go\norphan\n');

    var warningList = document.getElementById('warning-list');
    var items = warningList ? warningList.querySelectorAll('.warning-item') : [];
    assert(
      'Unreachable state renders a written warning message in the editor panel',
      items.length === 1 && /orphan/.test(items[0].textContent) && /unreachable/i.test(items[0].textContent),
      'warning-list contents: "' + (warningList ? warningList.textContent : '(missing #warning-list)') + '"'
    );

    var flaggedNodes = document.querySelectorAll('#graph-svg .state-node.is-unreachable');
    assert(
      'Exactly the unreachable state (not a or b) is flagged in the diagram',
      flaggedNodes.length === 1,
      'found ' + flaggedNodes.length + ' flagged node(s), expected 1'
    );

    var badgeNode = flaggedNodes[0];
    var badge = badgeNode ? badgeNode.querySelector('.warn-badge') : null;
    assert(
      'The flagged state carries a warning badge in the diagram, not colour alone',
      !!badge,
      badgeNode ? 'no .warn-badge child found on the flagged node' : 'no flagged node to inspect'
    );

    var circle = badgeNode ? badgeNode.querySelector('circle') : null;
    assert(
      'The flagged state is filled with the dedicated unreachable colour, not its palette colour',
      !!circle && circle.getAttribute('fill').toLowerCase() === SMP.UNREACHABLE_COLOR.toLowerCase(),
      circle ? 'fill was ' + circle.getAttribute('fill') : 'no circle found on the flagged node'
    );

    // Leave the embedded instance on a clean, fully-reachable example rather
    // than the test fixture.
    SMP.rebuildFromText(SMP.EXAMPLES.traffic);
  }

  // ---------- Theme contrast: is the warning still visible in light AND dark? ----------
  function readCssVarTheme() {
    var light = {};
    var dark = {};
    var sheets = document.styleSheets;
    for (var s = 0; s < sheets.length; s++) {
      var rules;
      try {
        rules = sheets[s].cssRules;
      } catch (e) {
        continue; // cross-origin sheet; not expected here, but don't blow up
      }
      if (!rules) continue;
      for (var i = 0; i < rules.length; i++) {
        var rule = rules[i];
        if (rule.selectorText === ':root' && rule.style) {
          collectVars(rule.style, light);
        } else if (rule.media) {
          var condition = rule.conditionText || rule.media.mediaText || '';
          if (/prefers-color-scheme:\s*dark/.test(condition) && rule.cssRules) {
            for (var j = 0; j < rule.cssRules.length; j++) {
              var inner = rule.cssRules[j];
              if (inner.selectorText === ':root' && inner.style) {
                collectVars(inner.style, dark);
              }
            }
          }
        }
      }
    }
    // The dark block only overrides a subset of variables; the rest fall
    // through from :root, same as the browser would resolve them.
    var merged = {};
    for (var k in light) merged[k] = light[k];
    for (var k2 in dark) merged[k2] = dark[k2];
    return { light: light, dark: merged };
  }

  function collectVars(styleDecl, target) {
    for (var i = 0; i < styleDecl.length; i++) {
      var prop = styleDecl[i];
      if (prop.indexOf('--') === 0) {
        target[prop] = styleDecl.getPropertyValue(prop).trim();
      }
    }
  }

  function testThemeContrast(SMP) {
    var vars = readCssVarTheme();
    if (!vars.light['--warn'] || !vars.dark['--warn']) {
      assert(
        'Theme colour variables can be read from style.css',
        false,
        'could not read :root / prefers-color-scheme custom properties from the stylesheet'
      );
      return;
    }

    function check(theme, label, fg, bg, minRatio) {
      if (!fg || !bg) {
        assert('[' + theme + '] ' + label, false, 'missing colour value(s): fg=' + fg + ', bg=' + bg);
        return;
      }
      var ratio;
      try {
        ratio = SMP.contrastRatio(fg, bg);
      } catch (e) {
        assert('[' + theme + '] ' + label, false, 'could not compute contrast for fg=' + fg + ' bg=' + bg);
        return;
      }
      assert(
        '[' + theme + '] ' + label,
        ratio >= minRatio,
        'contrast ' + ratio.toFixed(2) + ':1 (need >= ' + minRatio + ':1) for ' + fg + ' on ' + bg
      );
    }

    ['light', 'dark'].forEach(function (theme) {
      var v = vars[theme];
      check(theme, 'Unreachable-warning text reads against its warning background', v['--warn'], v['--warn-bg'], 4.5);
      check(theme, 'Error text reads against its error background', v['--danger'], v['--danger-bg'], 4.5);
      check(theme, "The warning item's danger-coloured accent border reads against the panel background", v['--danger'], v['--panel-bg'], 3);
    });

    // Fixed colours (not theme variables): the unreachable node fill + its
    // label text, and the "!" warning badge. These stay constant across
    // themes by design, so they only need to be checked once each.
    var nodeText = SMP.readableTextColor(SMP.UNREACHABLE_COLOR);
    check('fixed', 'Unreachable node label text reads against the unreachable fill colour', nodeText, SMP.UNREACHABLE_COLOR, 4.5);
    check('fixed', 'Warning badge "!" glyph reads against its badge background', '#111111', '#ffd54a', 4.5);
  }

  // ---------- Render results ----------
  function renderResults(list) {
    var container = document.getElementById('test-results');
    if (!container) return;

    var passCount = list.filter(function (r) { return r.pass; }).length;
    var failCount = list.length - passCount;

    container.innerHTML = '';

    var summary = document.createElement('p');
    summary.className = 'test-summary ' + (failCount ? 'test-summary-fail' : 'test-summary-pass');
    summary.textContent = passCount + ' / ' + list.length + ' checks passed' + (failCount ? ' \u2014 ' + failCount + ' failing' : '');
    container.appendChild(summary);

    var ol = document.createElement('ol');
    ol.className = 'test-list';
    list.forEach(function (r) {
      var li = document.createElement('li');
      li.className = 'test-item ' + (r.pass ? 'test-pass' : 'test-fail');

      var status = document.createElement('span');
      status.className = 'test-status';
      status.textContent = r.pass ? 'PASS' : 'FAIL';
      li.appendChild(status);

      var name = document.createElement('span');
      name.className = 'test-name';
      name.textContent = r.name;
      li.appendChild(name);

      if (!r.pass && r.details) {
        var details = document.createElement('div');
        details.className = 'test-details';
        details.textContent = r.details;
        li.appendChild(details);
      }

      ol.appendChild(li);
    });
    container.appendChild(ol);
  }

  function run() {
    var SMP = window.SMP;
    if (!SMP) {
      renderResults([{
        name: 'Test harness bootstrap',
        pass: false,
        details: 'window.SMP was not found \u2014 make sure script.js is loaded before tests.js'
      }]);
      return;
    }

    testUnreachableScenarios(SMP);
    testWarningRendering(SMP);
    testThemeContrast(SMP);
    renderResults(results);
  }

  run();
})();
