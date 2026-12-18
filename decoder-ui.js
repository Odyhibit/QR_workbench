// decoder-ui.js
// UI functions, event handlers, and display updates

// Format-info legend (Tab 2). The first 5 format modules, as they appear in the QR
// (after the format XOR mask 10101), are [2 ECC bits][3 mask bits]. Black = 1, white = 0.
const FORMAT_LEGEND_ECC_BITS = { L: 0b01, M: 0b00, Q: 0b11, H: 0b10 };
const FORMAT_LEGEND_XOR = 0b10101;
const FORMAT_ECC_COLOR = '#B71C1C';  // dark red: ECC level bits
const FORMAT_MASK_COLOR = '#1565C0'; // blue: mask pattern bits

// The 5 format modules holding ECC level / mask pattern, as bounding boxes in module
// coordinates, for both copies of the format info (see extractFormatInfo / ...Copy2).
function getFormatOutlineGroups(moduleCount) {
    const last = moduleCount - 1;
    return [
        // Copy 1: row 8, columns 0-4 (bits 0-1 = ECC, bits 2-4 = mask)
        { color: FORMAT_ECC_COLOR,  minRow: 8, maxRow: 8, minCol: 0, maxCol: 1 },
        { color: FORMAT_MASK_COLOR, minRow: 8, maxRow: 8, minCol: 2, maxCol: 4 },
        // Copy 2: column 8, rows last..last-4
        { color: FORMAT_ECC_COLOR,  minRow: last - 1, maxRow: last,     minCol: 8, maxCol: 8 },
        { color: FORMAT_MASK_COLOR, minRow: last - 4, maxRow: last - 2, minCol: 8, maxCol: 8 }
    ];
}

// Outline the same groups on the photo, following the perspective grid. Drawn on the
// Load Image tab once the grid is placed.
function drawFormatOutlinesOnImage(moduleCount) {
    if (!gridHomography) return;
    const inset = 0.08; // in module units, keeps neighbouring groups from overlapping
    ctx.save();
    ctx.lineWidth = Math.max(2, canvas.width / 400);
    for (const g of getFormatOutlineGroups(moduleCount)) {
        const x0 = (g.minCol + inset) / moduleCount, x1 = (g.maxCol + 1 - inset) / moduleCount;
        const y0 = (g.minRow + inset) / moduleCount, y1 = (g.maxRow + 1 - inset) / moduleCount;
        const pts = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]
            .map(([u, v]) => applyHomography(gridHomography, u, v));
        if (pts.some(pt => !pt)) continue;
        ctx.strokeStyle = g.color;
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < 4; i++) ctx.lineTo(pts[i].x, pts[i].y);
        ctx.closePath();
        ctx.stroke();
    }
    ctx.restore();
}

function getFormatLegendBits(eccBits, maskPattern) {
    // Pre-XOR 5 data bits are (ecc << 3) | mask; XOR with the first 5 bits of the format mask.
    return (((eccBits << 3) | maskPattern) ^ FORMAT_LEGEND_XOR);
}

// Build the small black/white module graphic for a value of `bitCount` bits (MSB first)
function createFormatBitsElement(value, bitCount) {
    const bits = document.createElement('span');
    bits.className = 'format-legend-bits';
    for (let i = bitCount - 1; i >= 0; i--) {
        const bit = document.createElement('span');
        bit.className = 'format-legend-bit ' + (((value >> i) & 1) ? 'b1' : 'b0');
        bits.appendChild(bit);
    }
    return bits;
}

function buildFormatLegend() {
    const container = document.getElementById('formatLegend');
    if (!container) return;
    container.innerHTML = '';

    // One bordered group around all ECC levels, one around all masks
    const eccGroup = document.createElement('div');
    eccGroup.className = 'format-legend-group ecc';
    const maskGroup = document.createElement('div');
    maskGroup.className = 'format-legend-group mask';
    container.appendChild(eccGroup);
    container.appendChild(maskGroup);

    const addItem = (key, label, value, bitCount) => {
        const item = document.createElement('div');
        item.className = 'format-legend-item ' + (key.startsWith('ecc') ? 'ecc' : 'mask');
        item.dataset.key = key;
        const bits = createFormatBitsElement(value, bitCount);
        const text = document.createElement('span');
        text.textContent = label;
        item.appendChild(bits);
        item.appendChild(text);
        (key.startsWith('ecc') ? eccGroup : maskGroup).appendChild(item);
    };

    // Column 1: ECC levels. Columns 2-3: masks 0-3 and 4-7 (grid fills column by column).
    const eccOrder = ['L', 'M', 'Q', 'H'];
    for (const level of eccOrder) {
        // 2 ECC bits = top 2 of the 5-bit value with mask bits zeroed, then XORed
        const value = (getFormatLegendBits(FORMAT_LEGEND_ECC_BITS[level], 0) >> 3) & 0b11;
        addItem('ecc' + level, 'ECC ' + level, value, 2);
    }
    for (let m = 0; m < 8; m++) {
        const value = getFormatLegendBits(0, m) & 0b111;
        addItem('mask' + m, 'Mask ' + m, value, 3);
    }
    updateFormatLegendHighlight();
}

function updateFormatLegendHighlight() {
    const container = document.getElementById('formatLegend');
    if (!container) return;
    const activeKeys = [];
    if (typeof currentEccLevel === 'string' && currentEccLevel) activeKeys.push('ecc' + currentEccLevel);
    if (typeof currentMaskPattern === 'number' && currentMaskPattern >= 0) activeKeys.push('mask' + currentMaskPattern);
    container.querySelectorAll('.format-legend-item').forEach(item => {
        item.classList.toggle('active', activeKeys.includes(item.dataset.key));
    });

    // Matching graphics beside the ECC / mask dropdowns in each Format Information panel
    const eccValue = (typeof currentEccLevel === 'string' && FORMAT_LEGEND_ECC_BITS[currentEccLevel] !== undefined)
        ? (getFormatLegendBits(FORMAT_LEGEND_ECC_BITS[currentEccLevel], 0) >> 3) & 0b11 : null;
    const maskValue = (typeof currentMaskPattern === 'number' && currentMaskPattern >= 0)
        ? getFormatLegendBits(0, currentMaskPattern) & 0b111 : null;
    document.querySelectorAll('.format-bits-indicator').forEach(holder => {
        holder.innerHTML = '';
        const isEcc = holder.dataset.kind === 'ecc';
        const value = isEcc ? eccValue : maskValue;
        if (value !== null) holder.appendChild(createFormatBitsElement(value, isEcc ? 2 : 3));
    });
}

// Update ECC level dropdowns (syncs Tab 1, Tab 2, and Tab 3's copies)
function updateEccDropdowns(eccLevel) {
    ['eccLevelSelect', 'eccLevelSelect2', 'eccLevelSelect3'].forEach(id => {
        const select = document.getElementById(id);
        if (select) select.value = eccLevel || '';
    });
    updateFormatLegendHighlight();
}

// Update mask pattern dropdowns (syncs Tab 1, Tab 2, and Tab 3's copies)
function updateMaskDropdowns(maskPattern) {
    const value = maskPattern !== undefined && maskPattern !== null ? maskPattern.toString() : '-1';
    ['maskPatternSelect', 'maskPatternSelect2', 'maskPatternSelect3'].forEach(id => {
        const select = document.getElementById(id);
        if (select) select.value = value;
    });
    updateFormatLegendHighlight();
}

// Update Data Mode dropdowns (syncs Tab 2's and Tab 3's copies). `enabled` is
// optional - pass it to also set the disabled state; omit to leave that alone.
function updateDataModeDropdowns(value, enabled) {
    ['dataModeSelect', 'dataModeSelect3'].forEach(id => {
        const select = document.getElementById(id);
        if (!select) return;
        select.value = value || '';
        if (enabled !== undefined) select.disabled = !enabled;
    });
}

// Reset the Data Mode dropdowns to their default (unset, disabled-until-decoded) state.
function resetDataModeSelect() {
    updateDataModeDropdowns('', false);
}

// Handle Data Mode dropdown change - lets the user override an auto-detected (or
// unrecognized) mode indicator, e.g. a QR code edited for a CTF where the mode bits
// were tampered with but the rest of the bitstream is intact. Overriding only changes
// how the already-read header bits are interpreted, not their position in the
// bitstream, so no matrix/bitstream reset is needed - just redo size and message
// decoding against the (possibly overridden) mode.
function onDataModeChange(newValue) {
    if (newValue === currentDataMode) return;

    currentDataMode = newValue;
    updateDataModeDropdowns(newValue, true);

    isSizeDecoded = false;
    decodedMessageSize = null;
    setMessageSizeText('-');

    const decodeSizeButton = document.getElementById('decodeSizeButton');
    if (decodeSizeButton) {
        decodeSizeButton.disabled = !['Numeric', 'Alphanumeric', 'Byte'].includes(newValue);
    }

    // Keep this available rather than disabling it - overriding the mode should let
    // the user immediately try "Decode Message" again (e.g. to compare the raw
    // message before error correction against the corrected one after), the same
    // way it's available right after de-interleaving.
    const decodeMessageButton = document.getElementById('decodeMessageButton');
    if (decodeMessageButton) {
        decodeMessageButton.disabled = !['Numeric', 'Alphanumeric', 'Byte'].includes(newValue);
    }

    const messageBox = document.getElementById('decodedMessageBox');
    if (messageBox) messageBox.style.display = 'none';

    if (newValue) {
        showMessage(`Data mode overridden to ${newValue}. Decode size (and the message) again to apply it.`, 'info');
    }
}

// Update the "Blocks" count display (kept in sync across tabs).
function setBlockCountText(text) {
    ['blockCount', 'blockCount3'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.textContent = text;
    });
}

// Update the "Message Size" display (kept in sync across tabs).
function setMessageSizeText(text) {
    ['messageSize', 'messageSize3'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.textContent = text;
    });
}

// Update the "Version" display (kept in sync across Tab 1, Tab 2, and Tab 3).
function setVersionInfoText(moduleCount, version) {
    const sizeText = `${moduleCount}x${moduleCount}`;
    const labelText = `Version ${version}:`;
    [['versionInfo', 'versionLabel'], ['versionInfo2', 'versionLabel2'], ['versionInfo3', 'versionLabel3']].forEach(([infoId, labelId]) => {
        const infoEl = document.getElementById(infoId);
        const labelEl = document.getElementById(labelId);
        if (infoEl) infoEl.textContent = sizeText;
        if (labelEl) labelEl.textContent = labelText;
    });
}

// Handle ECC dropdown change
function onEccLevelChange(newValue) {
    const oldValue = currentEccLevel;
    currentEccLevel = newValue;

    // Keep every copy of the dropdown in sync (Tab 1, Tab 2, Tab 3)
    updateEccDropdowns(newValue);

    // Reset decoder state if value actually changed and we have a matrix
    if (oldValue !== newValue && originalMatrix) {
        resetToOriginalMatrix();
    }
}

// Handle mask pattern dropdown change
function onMaskPatternChange(newValue) {
    const maskValue = parseInt(newValue);
    const oldValue = currentMaskPattern;
    currentMaskPattern = maskValue;

    // Keep every copy of the dropdown in sync (Tab 1, Tab 2, Tab 3)
    updateMaskDropdowns(maskValue);

    // Update unmask button text
    const unmaskButton = document.getElementById('unmaskButton');
    if (unmaskButton && maskValue >= 0) {
        unmaskButton.textContent = `Unmask ${maskValue}`;
        unmaskButton.disabled = false;
    }

    // Reset decoder state if value actually changed and we have a matrix
    if (oldValue !== maskValue && originalMatrix) {
        resetToOriginalMatrix();
    }

    drawMaskPatternQR();
}

// Reset to original matrix state (before unmasking) and clear all downstream state
function resetToOriginalMatrix() {
    if (!originalMatrix) return;
    restoreMaskPanel();

    // Restore matrix from original
    const moduleCount = originalMatrix.length;
    moduleMatrix = originalMatrix.map(row => [...row]);

    // Reset used modules
    usedModules = Array(moduleCount).fill(null).map(() => Array(moduleCount).fill(false));

    // Reset state flags
    isUnmasked = false;
    isModeDecoded = false;
    isSizeDecoded = false;
    isBitstreamRecovered = false;
    currentDataMode = '';
    eciAssignment = null;
    eciEncoding = null;
    dataPositions = [];
    bitstreamIndex = 0;
    currentHighlight = [];
    recoveredBitstream = '';
    deinterleavedDataBits = '';
    decodedMessageSize = null;
    lastDeinterleaveMeta = null;
    qrBlocks = [];
    currentEcStep = 0;
    syndromeCalculated = false;
    errorCodewordOutlines = [];

    // Reset buttons - Tab 2/3
    const unmaskButton = document.getElementById('unmaskButton');
    if (unmaskButton) {
        unmaskButton.disabled = currentMaskPattern < 0;
        if (currentMaskPattern >= 0) {
            unmaskButton.textContent = `Unmask ${currentMaskPattern}`;
        }
    }

    document.getElementById('recoverAllButton').disabled = true;
    document.getElementById('nextByteButton').disabled = true;
    document.getElementById('deinterleaveButton').disabled = true;
    document.getElementById('decodeModeButton').disabled = true;
    document.getElementById('decodeSizeButton').disabled = true;

    // Reset buttons - Tab 4
    document.getElementById('calculateSyndromesButton').disabled = true;
    document.getElementById('findErrorLocationsButton').disabled = true;
    document.getElementById('calculateErrorValuesButton').disabled = true;
    document.getElementById('applyCorrectionsButton').disabled = true;
    document.getElementById('decodeMessageButton').disabled = true;

    // Clear display panels
    document.getElementById('codewordDisplay').innerHTML = '';
    document.getElementById('blockDisplay').innerHTML = '';
    document.getElementById('ecStatus').style.display = 'none';
    document.getElementById('ecStatusContent').innerHTML = '';
    document.getElementById('decodedMessageBox').style.display = 'none';
    document.getElementById('decodedMessageContent').innerHTML = '';

    // Hide legend
    const legend = document.getElementById('bitstreamLegend');
    if (legend) legend.style.display = 'none';

    // Reset info displays
    setBlockCountText('-');
    resetDataModeSelect();
    setMessageSizeText('-');

    // Reset marked components visuals (keep the toggle state)
    // Redraw the cleaned QR
    drawCleanQR();
}

// Calculate which mask patterns would result in byte mode (0100)
function calculateByteMaskHint() {
    if (!moduleMatrix) return null;

    const moduleCount = moduleMatrix.length;

    // Build data positions to find first 4 data bits
    // This replicates buildDataPositions logic but we just need first 4
    const positions = [];
    let row = moduleCount - 1;
    let col = moduleCount - 1;
    let goingUp = true;
    let inRightColumn = true;
    let safetyCounter = 0;
    const maxModules = moduleCount * moduleCount;

    while (safetyCounter < maxModules && col >= 0 && positions.length < 4) {
        safetyCounter++;

        const currentCol = inRightColumn ? col : col - 1;

        if (!isFunctionModule(row, currentCol, moduleCount)) {
            positions.push({
                row,
                col: currentCol,
                bit: moduleMatrix[row][currentCol] ? 1 : 0
            });
        }

        if (inRightColumn) {
            inRightColumn = false;
        } else {
            inRightColumn = true;

            if (goingUp) {
                row--;
                if (row < 0) {
                    goingUp = false;
                    col -= 2;
                    if (col === 6) col--;
                    row = 0;
                }
            } else {
                row++;
                if (row >= moduleCount) {
                    goingUp = true;
                    col -= 2;
                    if (col === 6) col--;
                    row = moduleCount - 1;
                }
            }

            if (col < 0) break;
        }
    }

    if (positions.length < 4) return null;

    // For each mask pattern, calculate what the unmasked mode indicator would be
    const validMasks = [];

    for (let mask = 0; mask < 8; mask++) {
        let modeValue = 0;
        for (let i = 0; i < 4; i++) {
            const pos = positions[i];
            let bitValue = pos.bit;

            // Apply mask pattern to see what the unmasked value would be
            if (shouldFlipModule(pos.row, pos.col, mask)) {
                bitValue = bitValue ? 0 : 1;
            }

            modeValue = (modeValue << 1) | bitValue;
        }

        // Check if this would be byte mode (0100 = 4)
        if (modeValue === 0b0100) {
            validMasks.push(mask);
        }
    }

    return validMasks;
}

// Update the byte mask hint display (syncs Tab 1, Tab 2, and Tab 3's copies)
function setByteMaskHintText(text) {
    ['byteMaskHint', 'byteMaskHint2', 'byteMaskHint3'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.textContent = text;
    });
}

function updateByteMaskHint() {
    if (!moduleMatrix) {
        setByteMaskHintText('-');
        return;
    }

    const validMasks = calculateByteMaskHint();

    let hintText = '-';
    if (validMasks && validMasks.length > 0) {
        hintText = validMasks.join(', ');
    } else if (validMasks && validMasks.length === 0) {
        hintText = 'none';
    }

    setByteMaskHintText(hintText);
}

// Initialize dropdown event listeners (called from decoder.js)
function initFormatDropdowns() {
    ['eccLevelSelect', 'eccLevelSelect2', 'eccLevelSelect3'].forEach(id => {
        const select = document.getElementById(id);
        if (select) {
            select.addEventListener('change', function() {
                onEccLevelChange(this.value);
            });
        }
    });

    ['maskPatternSelect', 'maskPatternSelect2', 'maskPatternSelect3'].forEach(id => {
        const select = document.getElementById(id);
        if (select) {
            select.addEventListener('change', function() {
                onMaskPatternChange(this.value);
            });
        }
    });

    ['dataModeSelect', 'dataModeSelect3'].forEach(id => {
        const select = document.getElementById(id);
        if (select) {
            select.addEventListener('change', function() {
                onDataModeChange(this.value);
            });
        }
    });
}

// Tab switching
function switchTab(tabIndex) {
    const tabs = document.querySelectorAll('.tab-button');
    const contents = document.querySelectorAll('.tab-content');

    tabs.forEach((tab, index) => {
        if (index === tabIndex) {
            tab.classList.add('active');
        } else {
            tab.classList.remove('active');
        }
    });

    contents.forEach((content, index) => {
        if (index === tabIndex) {
            content.classList.add('active');
        } else {
            content.classList.remove('active');
        }
    });

    // Redraw appropriate canvas when switching tabs
    // The source canvas is already redrawn when its image or grid changes.
    // Merely viewing it must not resample and reset the decoding workflow.
    if (tabIndex === 1 || tabIndex === 2) {
        // Tabs 2-3: Redraw cleaned QR canvas
        if (moduleMatrix) {
            drawCleanQR();
        }
    } else if (tabIndex === 3) {
        drawErrorCorrectionQR();
    }
}

function readCornersFromInputs() {
    const corners = {};

    Object.keys(cornerInputs).forEach(key => {
        corners[key] = {
            x: Math.round(parseFloat(cornerInputs[key].x.value) || 0),
            y: Math.round(parseFloat(cornerInputs[key].y.value) || 0)
        };
    });

    return corners;
}

function writeCornersToInputs(corners) {
    Object.keys(cornerInputs).forEach(key => {
        if (!corners || !corners[key]) return;
        cornerInputs[key].x.value = Math.round(corners[key].x);
        cornerInputs[key].y.value = Math.round(corners[key].y);
    });
}

function setCornersFromBorders(top, bottom, left, right) {
    if (!currentImage) return;

    const x1 = left;
    const y1 = top;
    const x2 = currentImage.width - right;
    const y2 = currentImage.height - bottom;

    qrCorners = {
        topLeft: { x: x1, y: y1 },
        topRight: { x: x2, y: y1 },
        bottomRight: { x: x2, y: y2 },
        bottomLeft: { x: x1, y: y2 }
    };

    writeCornersToInputs(qrCorners);
}

function onCornerInputChange() {
    qrCorners = readCornersFromInputs();
    writeCornersToInputs(qrCorners);
    drawImageWithGrid();
}

function advanceCornerSelection(currentCorner) {
    const order = ['topLeft', 'topRight', 'bottomRight', 'bottomLeft'];
    const nextIndex = (order.indexOf(currentCorner) + 1) % order.length;
    cornerSelect.value = order[nextIndex];
}

// Toggle marking components
function toggleMark(component) {
    markedComponents[component] = !markedComponents[component];
    const button = document.getElementById('mark' + component.charAt(0).toUpperCase() + component.slice(1));
    if (markedComponents[component]) {
        button.classList.add('active');
    } else {
        button.classList.remove('active');
    }
    drawCleanQR();
}

// Get color for module based on marking state
function getModuleColor(row, col, isBlack, moduleCount) {
    // Highlight modules currently being read for the next byte
    const isHighlighted = currentHighlight.some(pos => pos.row === row && pos.col === col);
    if (isHighlighted) {
        return isBlack ? '#B8860B' : '#FFF8B5'; // Dark yellow / Light yellow
    }

    // Check if module has been used/decoded (always show this first)
    if (usedModules && usedModules[row] && usedModules[row][col]) {
        return isBlack ? '#404040' : '#D3D3D3'; // Dark grey / Light grey
    }

    // Check each component in order of priority
    if (markedComponents.finders && isFinderModule(row, col, moduleCount)) {
        return isBlack ? '#006400' : '#90EE90'; // Dark green / Light green
    }

    if (markedComponents.alignment && isAlignmentModule(row, col, moduleCount)) {
        return isBlack ? '#800080' : '#DDA0DD'; // Dark purple / Light purple
    }

    if (markedComponents.format && isFormatModule(row, col, moduleCount)) {
        return isBlack ? '#8B0000' : '#FFB6C1'; // Dark red / Light red
    }

    if (markedComponents.timing && isTimingModule(row, col, moduleCount)) {
        return isBlack ? '#00008B' : '#ADD8E6'; // Dark blue / Light blue
    }

    if (markedComponents.dark && isDarkModule(row, col, moduleCount)) {
        return '#FF0000'; // 100% red - always red regardless of black/white
    }

    if (markedComponents.version && isVersionModule(row, col, moduleCount)) {
        return isBlack ? '#FF8C00' : '#FFE4B5'; // Dark orange / Light orange
    }

    // Default colors
    return isBlack ? 'black' : 'white';
}

// ---- Unmask animation (Tab 3) ----
// The mask canvas slides over the cleaned QR while turning 50% transparent, the real unmask
// happens and the mask is removed at once, then the QR grows to fill the area.
let isUnmaskAnimating = false;

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function restoreMaskPanel() {
    const qr = document.getElementById('cleanCanvas3');
    const mask = document.getElementById('maskCanvas');
    if (qr && qr.style) {
        qr.style.transition = '';
        qr.style.width = '';
        qr.style.maxWidth = '';
        qr.style.maxHeight = '';
        const qrPanel = qr.closest ? qr.closest('.canvas-container-small') : null;
        if (qrPanel && qrPanel.style) {
            qrPanel.style.transition = '';
            qrPanel.style.marginLeft = '';
        }
    }
    if (mask && mask.style) {
        mask.style.transition = '';
        mask.style.transform = '';
        mask.style.opacity = '';
        mask.style.mixBlendMode = '';
        mask.style.position = '';
        mask.style.zIndex = '';
        const panel = mask.closest ? mask.closest('.canvas-container-small') : null;
        if (panel && panel.style) panel.style.display = '';
    }
}

async function unmaskWithAnimation() {
    if (isUnmaskAnimating) return;
    if (!moduleMatrix || currentMaskPattern < 0 || isUnmasked) return;

    const qr = document.getElementById('cleanCanvas3');
    const mask = document.getElementById('maskCanvas');
    const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const qrRect = qr ? qr.getBoundingClientRect() : null;
    const maskRect = mask ? mask.getBoundingClientRect() : null;

    // Not visible (or the user prefers no motion): just unmask.
    if (reduceMotion || !qrRect || !maskRect || !qrRect.width || !maskRect.width) {
        unmaskQRCode();
        return;
    }

    isUnmaskAnimating = true;
    const unmaskButton = document.getElementById('unmaskButton');
    if (unmaskButton) unmaskButton.disabled = true;

    try {
        // 1. Slide the mask over the QR code while it turns 50% transparent, so it
        //    never covers the QR opaquely (multiply keeps its white modules see-through)
        mask.style.position = 'relative';
        mask.style.zIndex = '10';
        mask.style.mixBlendMode = 'multiply';
        mask.style.transition = 'transform 900ms ease-in-out, opacity 900ms ease-in-out';
        mask.style.transform = `translate(${qrRect.left - maskRect.left}px, ${qrRect.top - maskRect.top}px)`;
        mask.style.opacity = '0.5';
        await sleep(1050);

        // 2. Unmask and remove the mask in the same instant, so the mask never lingers
        //    over the new data
        unmaskQRCode();
        mask.style.transition = 'none';
        mask.style.opacity = '0';
        mask.style.transform = '';
        const panel = mask.closest('.canvas-container-small');
        if (panel) panel.style.display = 'none';

        // 3. Grow the cleaned QR to fill the freed space
        const row = qr.closest('.canvas-row');
        const available = row ? row.clientWidth - 30 : qrRect.width;
        const target = Math.max(qrRect.width, Math.min(600, available));
        qr.style.width = qrRect.width + 'px';
        qr.style.maxWidth = 'none';
        qr.style.maxHeight = 'none';
        qr.style.transition = 'width 700ms ease-in-out';
        void qr.offsetWidth; // commit the starting width before animating
        qr.style.width = target + 'px';

        // Slide the whole QR panel toward the centre of the row while it grows
        const qrPanel = qr.closest('.canvas-container-small');
        if (row && qrPanel) {
            const panelExtra = qrPanel.offsetWidth - qrRect.width; // padding around the canvas
            const centeredLeft = Math.max(0, (row.clientWidth - (target + panelExtra)) / 2);
            qrPanel.style.transition = 'margin-left 700ms ease-in-out';
            qrPanel.style.marginLeft = centeredLeft + 'px';
        }
        await sleep(750);
    } finally {
        isUnmaskAnimating = false;
        // If anything went wrong mid-way, make sure the unmask itself still happened
        if (!isUnmasked) unmaskQRCode();
    }
}

// Draw the mask pattern: black = module flipped by the mask, white = untouched/function module
function drawMaskPatternQR() {
    const canvas = document.getElementById('maskCanvas');
    const label = document.getElementById('maskPatternLabel');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    if (!moduleMatrix || currentMaskPattern < 0) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        canvas.width = 0;
        canvas.height = 0;
        if (label) label.textContent = '';
        return;
    }
    if (label) label.textContent = `(${currentMaskPattern})`;

    const moduleCount = moduleMatrix.length;
    const quietZone = 4;
    const modulePixelSize = 10;
    const canvasSize = (moduleCount + quietZone * 2) * modulePixelSize;
    canvas.width = canvasSize;
    canvas.height = canvasSize;

    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, canvasSize, canvasSize);
    ctx.fillStyle = 'black';
    for (let row = 0; row < moduleCount; row++) {
        for (let col = 0; col < moduleCount; col++) {
            if (isFunctionModule(row, col, moduleCount)) continue;
            if (shouldFlipModule(row, col, currentMaskPattern)) {
                ctx.fillRect((quietZone + col) * modulePixelSize, (quietZone + row) * modulePixelSize,
                    modulePixelSize, modulePixelSize);
            }
        }
    }

    // Light border so the grid extent is visible against the quiet zone
    ctx.strokeStyle = '#ccc';
    ctx.lineWidth = 1;
    ctx.strokeRect(quietZone * modulePixelSize - 0.5, quietZone * modulePixelSize - 0.5,
        moduleCount * modulePixelSize + 1, moduleCount * modulePixelSize + 1);
}

// Draw cleaned QR code with 4-module quiet zone
function drawCleanQR() {
    if (!moduleMatrix) return;
    drawMaskPatternQR();

    const moduleCount = moduleMatrix.length;
    const quietZone = 4; // 4 modules as per QR spec
    const modulePixelSize = 10; // Size of each module in pixels

    // Canvas size includes quiet zone
    const totalModules = moduleCount + (quietZone * 2);
    const canvasSize = totalModules * modulePixelSize;

    // Helper function to draw to a specific canvas
    const drawToCanvas = (canvas, ctx, showFormatOutlines = false) => {
        canvas.width = canvasSize;
        canvas.height = canvasSize;

        // Fill with white background
        ctx.fillStyle = 'white';
        ctx.fillRect(0, 0, canvasSize, canvasSize);

        // Draw modules with appropriate colors
        for (let row = 0; row < moduleCount; row++) {
            for (let col = 0; col < moduleCount; col++) {
                const isBlack = moduleMatrix[row][col];
                const color = getModuleColor(row, col, isBlack, moduleCount);

                if (color !== 'white') {
                    ctx.fillStyle = color;
                    const x = (quietZone + col) * modulePixelSize;
                    const y = (quietZone + row) * modulePixelSize;
                    ctx.fillRect(x, y, modulePixelSize, modulePixelSize);
                }
            }
        }

        // Draw outlines around highlighted modules (current byte being read)
        if (currentHighlight.length > 0) {
            ctx.strokeStyle = '#FF8C00'; // Dark orange
            ctx.lineWidth = 2;
            for (const pos of currentHighlight) {
                const x = (quietZone + pos.col) * modulePixelSize;
                const y = (quietZone + pos.row) * modulePixelSize;
                ctx.strokeRect(x, y, modulePixelSize, modulePixelSize);
            }
        }

        // Outline the 5 format bits that hold ECC level (dark red) and mask pattern (blue),
        // in both copies of the format info. Matches the legend borders.
        if (showFormatOutlines && markedComponents.format) {
            for (const g of getFormatOutlineGroups(moduleCount)) {
                ctx.strokeStyle = g.color;
                ctx.lineWidth = 2;
                // Inset by 1px so the 2px stroke sits inside the group's modules
                ctx.strokeRect(
                    (quietZone + g.minCol) * modulePixelSize + 1,
                    (quietZone + g.minRow) * modulePixelSize + 1,
                    (g.maxCol - g.minCol + 1) * modulePixelSize - 2,
                    (g.maxRow - g.minRow + 1) * modulePixelSize - 2
                );
            }
        }
    };

    // Draw to both canvases (Tab 2 and Tab 3); only Tab 2 shows the format-bit outlines
    drawToCanvas(cleanCanvas, cleanCtx, true);
    drawToCanvas(cleanCanvas3, cleanCtx3);
    drawErrorCorrectionQR();
}

function getCodewordOutlineBounds(positions) {
    if (!positions || !positions.length) return null;

    const rows = positions.map(pos => pos.row);
    const cols = positions.map(pos => pos.col);

    return {
        minRow: Math.min(...rows),
        maxRow: Math.max(...rows),
        minCol: Math.min(...cols),
        maxCol: Math.max(...cols)
    };
}

function updateErrorCodewordOutlines() {
    errorCodewordOutlines = [];

    if (!qrBlocks || !qrBlocks.length) return;

    qrBlocks.forEach((block, blockIdx) => {
        if (!block.errorPositions || !block.errorPositions.length) return;

        block.errorPositions.forEach(pos => {
            const positions = pos < block.dataBytes.length
                ? block.dataModulePositions && block.dataModulePositions[pos]
                : block.eccModulePositions && block.eccModulePositions[pos - block.dataBytes.length];
            const bounds = getCodewordOutlineBounds(positions);
            if (!bounds) return;

            errorCodewordOutlines.push({
                ...bounds,
                positions,
                blockIdx,
                codewordLabel: pos < block.dataBytes.length ? `D${pos}` : `E${pos - block.dataBytes.length}`
            });
        });
    });
}

function drawErrorCorrectionQR() {
    // Keep the preview in the original image's masked form while decoding
    // continues to use the unmasked working matrix.
    const previewMatrix = originalMatrix || moduleMatrix;
    if (!errorCanvas || !errorCtx || !previewMatrix) return;

    const moduleCount = previewMatrix.length;
    const quietZone = 4;
    const modulePixelSize = 10;
    const totalModules = moduleCount + (quietZone * 2);
    const canvasSize = totalModules * modulePixelSize;

    errorCanvas.width = canvasSize;
    errorCanvas.height = canvasSize;

    errorCtx.fillStyle = 'white';
    errorCtx.fillRect(0, 0, canvasSize, canvasSize);

    for (let row = 0; row < moduleCount; row++) {
        for (let col = 0; col < moduleCount; col++) {
            errorCtx.fillStyle = previewMatrix[row][col] ? 'black' : 'white';
            errorCtx.fillRect(
                (quietZone + col) * modulePixelSize,
                (quietZone + row) * modulePixelSize,
                modulePixelSize,
                modulePixelSize
            );
        }
    }

    if (!errorCodewordOutlines || !errorCodewordOutlines.length) return;

    errorCtx.save();
    errorCtx.fillStyle = 'rgba(255, 0, 0, 0.28)';

    // Fill corrected modules as one path so overlapping codewords
    // are painted once and stay a uniform shade.
    const covered = new Set();
    errorCtx.beginPath();
    errorCodewordOutlines.forEach(codeword => {
        if (!codeword.positions || !codeword.positions.length) return;

        codeword.positions.forEach(pos => {
            const key = pos.row * moduleCount + pos.col;
            if (covered.has(key)) return;

            covered.add(key);
            errorCtx.rect(
                (quietZone + pos.col) * modulePixelSize,
                (quietZone + pos.row) * modulePixelSize,
                modulePixelSize,
                modulePixelSize
            );
        });
    });
    errorCtx.fill();

    // Outline the union: stroke each edge where a covered
    // module borders an uncovered one
    errorCtx.strokeStyle = 'rgba(255, 0, 0, 0.9)';
    errorCtx.lineWidth = 2;
    errorCtx.beginPath();
    covered.forEach(key => {
        const row = Math.floor(key / moduleCount);
        const col = key % moduleCount;
        const x = (quietZone + col) * modulePixelSize;
        const y = (quietZone + row) * modulePixelSize;
        if (!covered.has((row - 1) * moduleCount + col)) {
            errorCtx.moveTo(x, y);
            errorCtx.lineTo(x + modulePixelSize, y);
        }
        if (!covered.has((row + 1) * moduleCount + col)) {
            errorCtx.moveTo(x, y + modulePixelSize);
            errorCtx.lineTo(x + modulePixelSize, y + modulePixelSize);
        }
        if (col === 0 || !covered.has(row * moduleCount + (col - 1))) {
            errorCtx.moveTo(x, y);
            errorCtx.lineTo(x, y + modulePixelSize);
        }
        if (col === moduleCount - 1 || !covered.has(row * moduleCount + (col + 1))) {
            errorCtx.moveTo(x + modulePixelSize, y);
            errorCtx.lineTo(x + modulePixelSize, y + modulePixelSize);
        }
    });
    errorCtx.stroke();

    errorCtx.restore();
}

// Draw the image and grid
function drawImageWithGrid() {
    if (!currentImage || !imageData) return;

    const version = parseInt(versionSelect.value);
    const moduleCount = getModuleCount(version);
    qrCorners = readCornersFromInputs();
    gridHomography = getGridHomography(qrCorners);

    // Update info display
    document.getElementById('moduleSize').textContent = getApproxModuleSize(qrCorners, moduleCount);
    setVersionInfoText(moduleCount, version);

    // Set canvas size to match image
    canvas.width = currentImage.width;
    canvas.height = currentImage.height;
    setDecoderCanvasDisplaySize();

    // Draw the image
    ctx.drawImage(currentImage, 0, 0);

    if (!gridHomography) return;

    // Draw grid
    ctx.strokeStyle = 'rgba(255, 0, 0, 0.5)';
    ctx.lineWidth = 1;

    // Draw vertical lines
    for (let i = 0; i <= moduleCount; i++) {
        const p1 = applyHomography(gridHomography, i / moduleCount, 0);
        const p2 = applyHomography(gridHomography, i / moduleCount, 1);
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
    }

    // Draw horizontal lines
    for (let i = 0; i <= moduleCount; i++) {
        const p1 = applyHomography(gridHomography, 0, i / moduleCount);
        const p2 = applyHomography(gridHomography, 1, i / moduleCount);
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
    }

    // Draw border outline
    ctx.strokeStyle = 'rgba(0, 255, 0, 0.7)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(qrCorners.topLeft.x, qrCorners.topLeft.y);
    ctx.lineTo(qrCorners.topRight.x, qrCorners.topRight.y);
    ctx.lineTo(qrCorners.bottomRight.x, qrCorners.bottomRight.y);
    ctx.lineTo(qrCorners.bottomLeft.x, qrCorners.bottomLeft.y);
    ctx.closePath();
    ctx.stroke();

    drawCornerHandles(qrCorners);

    // Sample modules and draw clean QR
    moduleMatrix = sampleModules();

    // Store original matrix for reset functionality
    if (moduleMatrix) {
        originalMatrix = moduleMatrix.map(row => [...row]);
    }

    // Reset usedModules for new image
    usedModules = Array(moduleCount).fill(null).map(() => Array(moduleCount).fill(false));
    isModeDecoded = false;
    isSizeDecoded = false;
    isBitstreamRecovered = false;
    currentDataMode = '';
    currentEccLevel = '';
    eciAssignment = null;
    eciEncoding = null;
    dataPositions = [];
    bitstreamIndex = 0;
    currentHighlight = [];
    recoveredBitstream = '';
    deinterleavedDataBits = '';

    resetBitstreamState();
    restoreMaskPanel();
    drawCleanQR();

    // Calculate byte mode mask hint
    updateByteMaskHint();

    // Auto-detect ECC level and mask pattern from the format info, using both redundant
    // copies (with BCH error correction) so a damaged strip in one corner doesn't sink
    // the detection. If neither copy is trustworthy, leave the choice to the user
    // instead of silently locking in a guess.
    const formatInfo = decodeFormatInfoRobust();
    if (formatInfo && formatInfo.reliable) {
        // Set state first so the dropdown updates (and the format graphics/legend they
        // refresh) see the detected values
        currentEccLevel = formatInfo.eccLevel;
        currentMaskPattern = formatInfo.maskPattern;

        // Update dropdowns with detected values
        updateEccDropdowns(formatInfo.eccLevel);
        updateMaskDropdowns(formatInfo.maskPattern);

        // Update unmask button
        const unmaskButton = document.getElementById('unmaskButton');
        unmaskButton.textContent = `Unmask ${currentMaskPattern}`;
        unmaskButton.disabled = false;
        isUnmasked = false; // Reset unmask state when new image loaded

        // Reset decode mode button
        const decodeModeButton = document.getElementById('decodeModeButton');
        decodeModeButton.disabled = true; // Disabled until unmask is clicked
        resetDataModeSelect();

        // Reset decode size button
        const decodeSizeButton = document.getElementById('decodeSizeButton');
        decodeSizeButton.disabled = true;
        setMessageSizeText('-');

        // These three format-info notices all share one dedupe key ('formatInfoStatus')
        // rather than being deduped on their exact wording: while dragging a corner
        // pixel by pixel, the sampled bits (and so the guessed ECC/mask/distance) can
        // change on every redraw, which would otherwise produce a constant stream of
        // slightly-different-looking banners. Sharing a key means only the first
        // status shown for this image sticks - later redraws still update the
        // dropdowns/state correctly, just without re-announcing every guess.
        if (formatInfo.distance > 0) {
            showMessage(
                `Format info auto-detected from the ${formatInfo.source} copy (corrected ${formatInfo.distance} damaged bit${formatInfo.distance === 1 ? '' : 's'}): ECC ${formatInfo.eccLevel}, mask ${formatInfo.maskPattern}. Override below if this looks wrong.`,
                'info',
                'formatInfoStatus'
            );
        } else if (formatInfo.source !== 'top-left') {
            // The primary (top-left) copy must have been unreadable/damaged for the
            // fallback copy to win outright - worth flagging even though no bits
            // needed correcting once we got there.
            showMessage(
                `Format info auto-detected from the ${formatInfo.source} copy: ECC ${formatInfo.eccLevel}, mask ${formatInfo.maskPattern}. (The top-left copy didn't match - that corner may be damaged.) Override below if this looks wrong.`,
                'info',
                'formatInfoStatus'
            );
        }
    } else {
        // Neither copy of the format info could be trusted - clear the choice rather
        // than lock in a guess, and let the user pick ECC level / mask pattern manually.
        currentEccLevel = '';
        currentMaskPattern = -1;
        updateEccDropdowns('');
        updateMaskDropdowns(-1);

        const unmaskButton = document.getElementById('unmaskButton');
        unmaskButton.textContent = 'Unmask';
        unmaskButton.disabled = true;

        const guessNote = formatInfo
            ? ` Closest guess was ECC ${formatInfo.eccLevel} / mask ${formatInfo.maskPattern}, but it differs from any valid format code by ${formatInfo.distance} bits - too damaged to trust.`
            : '';
        showMessage(
            `Could not reliably auto-detect the error correction level or mask pattern - both copies of the format info look damaged.${guessNote} Please select them manually in the Format Information panel to continue.`,
            'warning',
            'formatInfoStatus'
        );
    }

    // Reset block count display until deinterleave sets it
    setBlockCountText('-');

    // Enable/disable alignment button based on version (version 2+)
    const markAlignmentButton = document.getElementById('markAlignment');
    if (version >= 2) {
        markAlignmentButton.disabled = false;
    } else {
        markAlignmentButton.disabled = true;
        markedComponents.alignment = false;
        markAlignmentButton.classList.remove('active');
    }

    // Enable/disable version button based on version
    const markVersionButton = document.getElementById('markVersion');
    if (version >= 7) {
        markVersionButton.disabled = false;
    } else {
        markVersionButton.disabled = true;
        markedComponents.version = false;
        markVersionButton.classList.remove('active');
    }
    // Show where the ECC level / mask pattern bits sit in the photo
    drawFormatOutlinesOnImage(moduleCount);
}

function setDecoderCanvasDisplaySize() {
    const minDisplaySize = 520;
    const shortestSide = Math.min(currentImage.width, currentImage.height);
    const scale = shortestSide > 0 ? Math.max(1, minDisplaySize / shortestSide) : 1;

    canvas.style.width = `${Math.round(currentImage.width * scale)}px`;
    canvas.style.height = `${Math.round(currentImage.height * scale)}px`;
}

function getApproxModuleSize(corners, moduleCount) {
    if (!corners || !corners.topLeft || !corners.topRight || !corners.bottomLeft) {
        return '-';
    }

    const topWidth = Math.hypot(corners.topRight.x - corners.topLeft.x, corners.topRight.y - corners.topLeft.y);
    const leftHeight = Math.hypot(corners.bottomLeft.x - corners.topLeft.x, corners.bottomLeft.y - corners.topLeft.y);
    const moduleSize = ((topWidth + leftHeight) / 2) / moduleCount;
    return Number.isFinite(moduleSize) ? moduleSize.toFixed(2) : '-';
}

function drawCornerHandles(corners) {
    const labels = [
        ['topLeft', 'TL'],
        ['topRight', 'TR'],
        ['bottomRight', 'BR'],
        ['bottomLeft', 'BL']
    ];

    const rect = canvas.getBoundingClientRect();
    const displayScale = rect.width ? Math.max(canvas.width / rect.width, canvas.height / rect.height, 1) : 1;
    const handleRadius = Math.max(6, 7 * displayScale);
    const labelOffset = Math.max(8, 10 * displayScale);
    const labelSize = Math.max(13, 13 * displayScale);

    ctx.font = `bold ${labelSize}px Arial`;
    ctx.textBaseline = 'middle';
    labels.forEach(([key, label]) => {
        const point = corners[key];
        const isSelected = cornerSelect && cornerSelect.value === key;
        ctx.fillStyle = isSelected ? '#ff8c00' : '#4a9eff';
        ctx.beginPath();
        ctx.arc(point.x, point.y, isSelected ? handleRadius * 1.15 : handleRadius, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'white';
        ctx.strokeStyle = '#1a3a6b';
        ctx.lineWidth = Math.max(3, 3 * displayScale);
        ctx.strokeText(label, point.x + labelOffset, point.y);
        ctx.fillText(label, point.x + labelOffset, point.y);
    });
}

// Add a codeword to the visual display
function addCodewordToDisplay(codeword) {
    const container = document.getElementById('codewordDisplay');
    const legend = document.getElementById('bitstreamLegend');
    if (!container) return;

    // Show legend on first codeword and update it for current block count
    if (legend && container.children.length === 0) {
        const version = parseInt(versionSelect.value, 10);
        const config = getBlockConfig(version, currentEccLevel);
        const totalBlocks = config ? ((config.g1Blocks || 0) + (config.g2Blocks || 0)) : 1;

        // Show only the legend items for actual blocks
        const legendItems = legend.querySelectorAll('.legend-item');
        legendItems.forEach((item, index) => {
            item.style.display = index < totalBlocks ? 'flex' : 'none';
        });

        legend.style.display = 'flex';
    }

    // Calculate which block this codeword belongs to
    const version = parseInt(versionSelect.value, 10);
    const config = getBlockConfig(version, currentEccLevel);

    let blockIndex = 0;
    let isEcc = false;
    if (config) {
        const totalBlocks = (config.g1Blocks || 0) + (config.g2Blocks || 0);
        const codewordNumber = Math.floor(recoveredBitstream.replace(/\s+/g, '').length / 8) - 1;
        const totalData = (config.g1Blocks || 0) * (config.g1Data || 0) +
                        (config.g2Blocks || 0) * (config.g2Data || 0);

        // All data codewords come first, then all ECC codewords (both interleaved
        // round-robin across the blocks)
        isEcc = codewordNumber >= totalData;

        if (totalBlocks > 1) {
            if (!isEcc) {
                blockIndex = codewordNumber % totalBlocks;
            } else {
                blockIndex = (codewordNumber - totalData) % totalBlocks;
            }
        }
    }

    // Create codeword box
    const box = document.createElement('div');
    box.className = `codeword-box block-${blockIndex} current`;
    box.textContent = codeword;

    if (isEcc) {
        const label = document.createElement('span');
        label.className = 'block-label';
        label.textContent = 'EC';
        box.appendChild(label);
    }

    container.appendChild(box);

    // Remove "current" class after animation
    setTimeout(() => {
        box.classList.remove('current');
    }, 500);

    // Auto-scroll to show new codeword
    container.scrollTop = container.scrollHeight;
}

// ---- Bit-field highlighting in the codeword display (Decode Mode / Decode Size) ----
// Header fields (mode, character count, ...) don't follow byte boundaries, so they're
// outlined bit by bit. Each codeword box holds its 8 bits as spans; a field's outline is
// open at the side where it continues into the neighbouring codeword.
function highlightBitField(startBit, endBit, kind, label) {
    const container = document.getElementById('codewordDisplay');
    if (!container || typeof container.querySelectorAll !== 'function' ||
        typeof container.insertBefore !== 'function') return;
    if (!(endBit > startBit)) return;

    // Data codewords in order (EC codewords carry a label and come after their block's data)
    const boxes = Array.from(container.querySelectorAll('.codeword-box'))
        .filter(box => !box.querySelector('.block-label'));

    const field = { kind, start: startBit, end: endBit };
    for (let k = Math.floor(startBit / 8); k <= Math.floor((endBit - 1) / 8) && k < boxes.length; k++) {
        const box = boxes[k];
        if (!box.dataset.bits) {
            const text = box.textContent.replace(/\s+/g, '');
            if (!/^[01]+$/.test(text)) continue;
            box.dataset.bits = text;
            box._bitFields = new Array(text.length).fill(null);
        }
        for (let i = 0; i < box.dataset.bits.length; i++) {
            const g = k * 8 + i;
            if (g >= startBit && g < endBit) box._bitFields[i] = field;
        }
        renderCodewordBits(box);
    }
    addFieldLegendEntry(container, kind, label);
}

function renderCodewordBits(box) {
    const bits = box.dataset.bits;
    const fields = box._bitFields;
    const boxIndex = Array.from(box.parentNode.querySelectorAll('.codeword-box'))
        .filter(b => !b.querySelector('.block-label')).indexOf(box);
    box.textContent = '';
    box.classList.add('has-fields');
    for (let i = 0; i < bits.length; i++) {
        const span = document.createElement('span');
        span.textContent = bits[i];
        const f = fields[i];
        span.className = 'cw-bit';
        if (f) {
            const g = boxIndex * 8 + i;
            span.classList.add('field', 'field-' + f.kind);
            if (g === f.start || (i > 0 && fields[i - 1] !== f)) span.classList.add('field-first');
            if (g === f.end - 1 || (i < bits.length - 1 && fields[i + 1] !== f)) span.classList.add('field-last');
        }
        box.appendChild(span);
    }
}

function addFieldLegendEntry(container, kind, label) {
    let legend = container.querySelector('.field-legend');
    if (!legend) {
        legend = document.createElement('div');
        legend.className = 'field-legend';
        container.insertBefore(legend, container.firstChild);
    }
    let entry = legend.querySelector('[data-kind="' + kind + '"]');
    if (!entry) {
        entry = document.createElement('span');
        entry.className = 'field-legend-entry field-' + kind;
        entry.dataset.kind = kind;
        legend.appendChild(entry);
    }
    entry.textContent = label;
}

// Reorganize the bitstream display to show blocks in order (block 1, then block 2, etc.)
function reorganizeBitstreamDisplay(blocks) {
    const container = document.getElementById('codewordDisplay');
    if (!container) return;

    // Clear the existing display
    container.innerHTML = '';

    // Rebuild the display with blocks in order
    blocks.forEach((block, blockIdx) => {
        // Add data codewords for this block
        block.data.forEach((codeword) => {
            const box = document.createElement('div');
            box.className = `codeword-box block-${blockIdx % 5}`;
            box.textContent = codeword;

            container.appendChild(box);
        });

        // Add EC codewords for this block
        block.ec.forEach((codeword) => {
            const box = document.createElement('div');
            box.className = `codeword-box block-${blockIdx % 5}`;
            box.textContent = codeword;

            const label = document.createElement('span');
            label.className = 'block-label';
            label.textContent = `EC`;
            box.appendChild(label);

            container.appendChild(box);
        });
    });
}

// Display blocks as hex bytes
function displayBlocksAsHex() {
    const blockDisplay = document.getElementById('blockDisplay');
    if (!blockDisplay || !qrBlocks.length) return;

    let html = '';
    qrBlocks.forEach((block, idx) => {
        html += `<div class="block-container">`;
        html += `<div class="block-header">Block ${idx + 1}</div>`;

        // Data section
        html += `<div class="block-section">`;
        html += `<div class="block-section-label">Data (${block.dataBytes.length} bytes):</div>`;
        html += `<div class="byte-row">`;
        block.dataBytes.forEach((byte, i) => {
            const hexValue = byte.toString(16).toUpperCase().padStart(2, '0');
            let classes = 'byte-box';
            const dataId = `block${idx}-data${i}`;
            html += `<span class="${classes} block-${idx % 5}" id="${dataId}">${hexValue}</span>`;
        });
        html += `</div></div>`;

        // ECC section
        html += `<div class="block-section">`;
        html += `<div class="block-section-label">ECC (${block.eccBytes.length} bytes):</div>`;
        html += `<div class="byte-row">`;
        block.eccBytes.forEach((byte, i) => {
            const hexValue = byte.toString(16).toUpperCase().padStart(2, '0');
            const eccId = `block${idx}-ecc${i}`;
            html += `<span class="byte-box block-${idx % 5}" id="${eccId}">${hexValue}</span>`;
        });
        html += `</div></div>`;

        // Syndromes section (initially empty)
        html += `<div class="block-section" id="block${idx}-syndromes-section" style="display: none;">`;
        html += `<div class="block-section-label">Syndromes:</div>`;
        html += `<div class="syndrome-row" id="block${idx}-syndromes"></div>`;
        html += `</div>`;

        html += `</div>`;
    });

    blockDisplay.innerHTML = html;
}

// Copy data codewords to clipboard as space-delimited hex
function copyDataToClipboard(button) {
    if (!qrBlocks || qrBlocks.length === 0) {
        showMessage('No data blocks available. Please decode a QR code first.', 'error');
        return;
    }

    const allDataBytes = [];
    qrBlocks.forEach(block => {
        allDataBytes.push(...block.dataBytes);
    });

    const hexString = allDataBytes
        .map(byte => byte.toString(16).toUpperCase().padStart(2, '0'))
        .join(' ');

    navigator.clipboard.writeText(hexString).then(() => {
        // Visual feedback
        const originalText = button.textContent;
        button.textContent = 'Copied!';
        setTimeout(() => {
            button.textContent = originalText;
        }, 1500);
    }).catch(err => {
        showMessage('Failed to copy to clipboard: ' + err, 'error');
    });
}

// Copy ECC codewords to clipboard as space-delimited hex
function copyEccToClipboard(button) {
    if (!qrBlocks || qrBlocks.length === 0) {
        showMessage('No ECC blocks available. Please decode a QR code first.', 'error');
        return;
    }

    const allEccBytes = [];
    qrBlocks.forEach(block => {
        allEccBytes.push(...block.eccBytes);
    });

    const hexString = allEccBytes
        .map(byte => byte.toString(16).toUpperCase().padStart(2, '0'))
        .join(' ');

    navigator.clipboard.writeText(hexString).then(() => {
        // Visual feedback
        const originalText = button.textContent;
        button.textContent = 'Copied!';
        setTimeout(() => {
            button.textContent = originalText;
        }, 1500);
    }).catch(err => {
        showMessage('Failed to copy to clipboard: ' + err, 'error');
    });
}

// Reset all decoder state when loading a new image
function resetDecoderState() {
    restoreMaskPanel();
    // Starting a new image is a new "workflow" - let messages that already showed
    // for the previous image (e.g. format-info auto-detect notices) show again.
    if (typeof resetMessageHistory === 'function') resetMessageHistory();

    // Reset state variables
    moduleMatrix = null;
    originalMatrix = null;
    usedModules = null;
    qrCorners = null;
    gridHomography = null;
    isUnmasked = false;
    isModeDecoded = false;
    isSizeDecoded = false;
    isBitstreamRecovered = false;
    currentMaskPattern = -1;
    currentDataMode = '';
    currentEccLevel = '';
    dataPositions = [];
    bitstreamIndex = 0;
    recoveredBitstream = '';
    currentHighlight = [];
    deinterleavedDataBits = '';
    decodedMessageSize = null;
    lastDeinterleaveMeta = null;
    eciAssignment = null;
    eciEncoding = null;
    qrBlocks = [];
    currentEcStep = 0;
    syndromeCalculated = false;
    errorCodewordOutlines = [];

    // Clear canvases
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const cleanCtx = cleanCanvas.getContext('2d');
    cleanCtx.clearRect(0, 0, cleanCanvas.width, cleanCanvas.height);
    const cleanCtx3 = cleanCanvas3.getContext('2d');
    cleanCtx3.clearRect(0, 0, cleanCanvas3.width, cleanCanvas3.height);
    drawMaskPatternQR(); // matrix is null here, so this clears the mask view
    if (errorCtx && errorCanvas) {
        errorCtx.clearRect(0, 0, errorCanvas.width, errorCanvas.height);
    }

    // Reset button states - Tab 1
    // (All Tab 1 buttons are always enabled)

    // Reset button states - Tab 2
    document.getElementById('unmaskButton').disabled = true;
    document.getElementById('recoverAllButton').disabled = true;
    document.getElementById('nextByteButton').disabled = true;
    document.getElementById('deinterleaveButton').disabled = true;
    document.getElementById('decodeModeButton').disabled = true;
    document.getElementById('decodeSizeButton').disabled = true;
    document.getElementById('calculateSyndromesButton').disabled = true;
    document.getElementById('findErrorLocationsButton').disabled = true;
    document.getElementById('calculateErrorValuesButton').disabled = true;
    document.getElementById('applyCorrectionsButton').disabled = true;
    document.getElementById('decodeMessageButton').disabled = true;

    // Clear display panels
    document.getElementById('codewordDisplay').innerHTML = '';
    document.getElementById('blockDisplay').innerHTML = '';
    document.getElementById('ecStatus').style.display = 'none';
    document.getElementById('ecStatusContent').innerHTML = '';
    document.getElementById('decodedMessageBox').style.display = 'none';
    document.getElementById('decodedMessageContent').innerHTML = '';

    // Hide legend
    const legend = document.getElementById('bitstreamLegend');
    if (legend) legend.style.display = 'none';

    // Clear format information
    document.getElementById('versionInfo').textContent = '-';
    document.getElementById('versionInfo2').textContent = '-';
    document.getElementById('versionInfo3').textContent = '-';
    Object.values(cornerInputs).forEach(pair => {
        pair.x.value = 0;
        pair.y.value = 0;
    });
    if (cornerSelect) cornerSelect.value = 'topLeft';
    // Reset dropdowns
    updateEccDropdowns('');
    updateMaskDropdowns(-1);
    // Reset byte mask hint
    setByteMaskHintText('-');
    setBlockCountText('-');
    resetDataModeSelect();
    setMessageSizeText('-');

    // Reset marked components
    markedComponents = {
        finders: false,
        alignment: false,
        format: false,
        timing: false,
        dark: false,
        version: false
    };

    // Reset mark buttons
    document.getElementById('markFinders').classList.remove('active');
    document.getElementById('markAlignment').classList.remove('active');
    document.getElementById('markFormat').classList.remove('active');
    document.getElementById('markTiming').classList.remove('active');
    document.getElementById('markDark').classList.remove('active');
    document.getElementById('markVersion').classList.remove('active');
}
