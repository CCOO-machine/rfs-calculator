/* =============================================================================
 * RFS risk calculator — browser scoring engine
 * Pure function of the 11 model inputs; no DOM, no network, no dependencies.
 * Works in the browser (window.RFS) and in Node (module.exports) so the same
 * code that ships is the code that was verified against R.
 * ========================================================================== */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RFS = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /* Display label -> design-matrix column of the exported model.
   * Column order comes from rownames(model$importance):
   *  1-4   insulin: None, Mixed, Long-acting, Intermediate-acting   (ref: Short-acting)
   *  5-10  antibiotic: None, Quinolones, Two or more, Other, Penicillins, Cephalosporins
   *                                                                 (ref: Macrolides)
   *  11-17 NRS, APACHE, SOFA, phosphate, albumin pre, potassium post, albumin post
   *  18-20 nutrition: Mixed, Other, Whole-protein                   (ref: Short-peptide)
   *  21-23 calorie: >100%, 25-80%, 80-100%                          (ref: <25%)
   */
  var CAT = {
    insulin: {
      ref: 'Short-acting',
      items: [['None', 0], ['Mixed', 1], ['Long-acting', 2], ['Intermediate-acting', 3]]
    },
    antibiotic: {
      ref: 'Macrolides',
      items: [['None', 4], ['Quinolones', 5], ['Two or more agents', 6], ['Other', 7],
              ['Penicillins', 8], ['Cephalosporins', 9]]
    },
    nutrition: {
      ref: 'Short-peptide formula',
      items: [['Mixed', 17], ['Other', 18], ['Whole-protein formula', 19]]
    },
    calorie: {
      ref: '<25% of target',
      items: [['>100% of target', 20], ['25-80% of target', 21], ['80-100% of target', 22]]
    }
  };

  var MODEL = null, L = null, V = null, S = null, P = null;

  function b64ToBytes(s) {
    var bin = atob(s), n = bin.length, u = new Uint8Array(n);
    for (var i = 0; i < n; i++) u[i] = bin.charCodeAt(i);
    return u;
  }

  /* Build the 23-column numeric vector exactly as model.matrix(~ ., data) would. */
  function toVector(inp) {
    var x = new Float64Array(23);
    for (var key in CAT) {
      if (!Object.prototype.hasOwnProperty.call(CAT, key)) continue;
      var spec = CAT[key], chosen = inp[key];
      if (chosen === spec.ref) continue;
      var col = -1;
      for (var i = 0; i < spec.items.length; i++) {
        if (spec.items[i][0] === chosen) { col = spec.items[i][1]; break; }
      }
      if (col < 0) throw new Error('Unknown category for ' + key + ': ' + chosen);
      x[col] = 1;
    }
    x[10] = +inp.nrs2002;
    x[11] = +inp.apache;
    x[12] = +inp.sofa;
    x[13] = +inp.phosphatePre;
    x[14] = +inp.albuminPre;
    x[15] = +inp.potassiumPost;
    x[16] = +inp.albuminPost;
    for (var j = 0; j < 23; j++) if (!isFinite(x[j])) throw new Error('Invalid numeric input');
    return x;
  }

  /* Each tree: walk left while x <= split value, else take the sibling.
   * The exported layout guarantees right child = left child + 1. */
  function votesOfVector(x) {
    var nTrees = MODEL.nTrees, N = MODEL.nodesPerTree, per = MODEL.treesPerModel;
    var nModels = per.length, votes = new Uint32Array(nModels), t = 0;
    for (var mi = 0; mi < nModels; mi++) {
      var pos = 0;
      for (var k = 0; k < per[mi]; k++, t++) {
        var base = t * N, n = 0;
        for (;;) {
          var left = L[base + n];
          if (left === 0) { if (V[base + n] === 101) pos++; break; }
          n = (x[V[base + n] - 1] <= P[S[base + n]]) ? left : left + 1;
        }
      }
      votes[mi] = pos;
    }
    return votes;
  }

  function init(model) {
    MODEL = model || (typeof window !== 'undefined' ? window.RFS_MODEL : globalThis.RFS_MODEL);
    if (!MODEL) throw new Error('Model payload not loaded');
    L = b64ToBytes(MODEL.L);
    V = b64ToBytes(MODEL.V);
    var s8 = b64ToBytes(MODEL.S);
    var p8 = b64ToBytes(MODEL.P);
    S = new Uint16Array(s8.buffer, s8.byteOffset, s8.length >>> 1);
    P = new Float64Array(p8.buffer, p8.byteOffset, p8.length >>> 3);
    return true;
  }

  function predict(inp) {
    if (!MODEL) init();
    var votes = votesOfVector(toVector(inp));
    var per = MODEL.treesPerModel, nModels = per.length;
    var total = 0, pm = [], i;
    for (i = 0; i < nModels; i++) { pm.push(votes[i] / per[i]); total += votes[i]; }
    var p = total / MODEL.nTrees;
    return {
      p: p,
      perModel: pm,
      lo: Math.min.apply(null, pm),
      hi: Math.max.apply(null, pm),
      threshold: MODEL.threshold,
      high: p >= MODEL.threshold,
      baseline: MODEL.baseline
    };
  }

  return {
    init: init,
    predict: predict,
    toVector: toVector,
    votesOfVector: votesOfVector,
    CAT: CAT,
    meta: function () { return MODEL; }
  };
});
