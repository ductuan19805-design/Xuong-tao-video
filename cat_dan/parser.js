// Bộ đọc và kiểm tra kịch bản Cắt dán 3D (dùng chung cho giao diện xem trước trên web)
(function (root) {
  const KIEU_MAP = {
    'tuong xe': 'tuong_xe', 'xe tuong': 'tuong_xe', 'mo man': 'tuong_xe', 'tuong_xe': 'tuong_xe',
    'gap noi': 'gap_noi', 'lat trang': 'gap_noi', 'bao lat': 'gap_noi', 'gap_noi': 'gap_noi',
    'manh ghep': 'manh_ghep', 'xep manh': 'manh_ghep', 'vo manh': 'manh_ghep', 'manh_ghep': 'manh_ghep',
    'ho so': 'ho_so', 'den pin': 'ho_so', 'bi an': 'ho_so', 'toi': 'ho_so', 'ho_so': 'ho_so',
    'khoanh do': 'khoanh_do', 'bat giu': 'khoanh_do', 'danh dau': 'khoanh_do', 'khoanh_do': 'khoanh_do',
    've tuong': 've_tuong', 'tro ve': 've_tuong', 'ket': 've_tuong', 've_tuong': 've_tuong',
  };
  const KIEU_LABEL = {
    tuong_xe: 'Tường xé 3D',
    gap_noi: 'Báo gập nổi',
    manh_ghep: 'Mảnh ghép vỡ',
    ho_so: 'Hồ sơ đèn pin',
    khoanh_do: 'Khoanh mực đỏ',
    ve_tuong: 'Ảnh bay về tường',
  };
  function boDau(s) {
    return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().trim();
  }
  function chuanKieu(raw, idx) {
    const k = boDau(raw).replace(/[^a-z0-9_ ]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (KIEU_MAP[k]) return KIEU_MAP[k];
    for (const [alias, val] of Object.entries(KIEU_MAP)) {
      if (k.includes(alias)) return val;
    }
    return idx === 0 ? 'tuong_xe' : 'gap_noi';
  }
  function parse(text) {
    const lines = String(text || '').replace(/\r/g, '').split('\n');
    const kb = {
      ten: 'Phim cắt dán 3D',
      giong: 'Thiện Minh',
      nhac: 'tram_lang',
      ti_le: 'doc',
      anh_chinh_slot: 'chinh',
      anh_chinh_tim: '',
      canh: [],
      bai: '',
      bao: [],
    };
    let cur = null, inBai = false, baiLines = [];
    for (let i = 0; i < lines.length; i++) {
      const raw = lines[i].trim();
      if (!raw) continue;
      if (/^BÀI\s*ĐĂNG\s*:/i.test(raw)) {
        inBai = true;
        const rest = raw.replace(/^BÀI\s*ĐĂNG\s*:/i, '').trim();
        if (rest) baiLines.push(rest);
        continue;
      }
      if (inBai) { baiLines.push(raw); continue; }
      if (/^TÊN\s*:/i.test(raw)) { kb.ten = raw.replace(/^TÊN\s*:/i, '').trim() || kb.ten; continue; }
      if (/^GIỌNG\s*:/i.test(raw)) { kb.giong = raw.replace(/^GIỌNG\s*:/i, '').trim() || kb.giong; continue; }
      if (/^NHẠC\s*:/i.test(raw)) { kb.nhac = boDau(raw.replace(/^NHẠC\s*:/i, '')).replace(/[^a-z0-9_]+/g, '_').replace(/^_|_$/g, '') || kb.nhac; continue; }
      if (/^TỈ\s*LỆ\s*:/i.test(raw) || /^KHUNG\s*:/i.test(raw)) {
        const v = boDau(raw.split(':').slice(1).join(':'));
        kb.ti_le = v.includes('ngang') || v.includes('16') ? 'ngang' : 'doc';
        continue;
      }
      if (/^ẢNH\s*CHÍNH\s*:/i.test(raw)) {
        const parts = raw.replace(/^ẢNH\s*CHÍNH\s*:/i, '').split('|').map(x => x.trim()).filter(Boolean);
        for (const pt of parts) {
          const m = pt.match(/^\[([a-z0-9_-]+)\]$/i);
          if (m) kb.anh_chinh_slot = m[1].toLowerCase();
          else kb.anh_chinh_tim = pt;
        }
        continue;
      }
      if (/^CẢNH\s*:/i.test(raw)) {
        const parts = raw.replace(/^CẢNH\s*:/i, '').split('|').map(x => x.trim()).filter(Boolean);
        const idx = kb.canh.length;
        cur = {
          idx,
          kieu: chuanKieu(parts[0] || '', idx),
          nam: '',
          chu: '',
          anh_slot: '',
          tim: '',
          dam_dong: true,
          cau: [],
        };
        for (let k = 1; k < parts.length; k++) {
          const p = parts[k];
          if (/^NĂM\s*:/i.test(p) || /^NHÃN\s*:/i.test(p)) cur.nam = p.split(':').slice(1).join(':').trim();
          else if (/^CHỮ\s*:/i.test(p) || /^TỪ\s*KHÓA\s*:/i.test(p)) cur.chu = p.split(':').slice(1).join(':').trim();
          else if (/^ẢNH\s*:/i.test(p)) {
            const v = p.split(':').slice(1).join(':').trim();
            const m = v.match(/\[([a-z0-9_-]+)\]/i);
            cur.anh_slot = m ? m[1].toLowerCase() : boDau(v).replace(/[^a-z0-9_]+/g, '');
          } else if (/^TÌM\s*:/i.test(p)) cur.tim = p.split(':').slice(1).join(':').trim();
          else if (/^ĐÁM\s*ĐÔNG\s*:/i.test(p)) {
            const v = boDau(p.split(':').slice(1).join(':'));
            cur.dam_dong = !(v.includes('khong') || v === '0' || v === 'tat');
          }
        }
        if (!cur.anh_slot && cur.kieu !== 'tuong_xe' && cur.kieu !== 've_tuong') {
          cur.anh_slot = 'anh' + idx;
        }
        kb.canh.push(cur);
        continue;
      }
      if (!cur) {
        cur = { idx: 0, kieu: 'tuong_xe', nam: '', chu: '', anh_slot: '', tim: '', dam_dong: true, cau: [] };
        kb.canh.push(cur);
      }
      if (/^[\[(]\s*lặng\s*[\])]$/i.test(raw)) {
        cur.cau.push({ lang: true, loi: '' });
      } else {
        const loi = raw.replace(/^KỂ\s*:\s*/i, '').trim();
        if (loi) cur.cau.push({ lang: false, loi });
      }
    }
    kb.bai = baiLines.join('\n').trim();
    kb.canh = kb.canh.filter(c => c.cau.length > 0);
    // Đếm tổng câu đọc & ước lượng thời lượng
    let tongCau = 0, uocGiay = 0;
    for (const c of kb.canh) {
      let scS = 0.6;
      for (const q of c.cau) {
        if (q.lang) scS += 1.0;
        else {
          tongCau++;
          const w = q.loi.split(/\s+/).filter(Boolean).length;
          scS += Math.max(1.0, w / 3.9) + 0.25;
        }
      }
      c.uoc_giay = Math.round(scS * 10) / 10;
      uocGiay += scS;
    }
    kb.tong_cau = tongCau;
    kb.uoc_giay = Math.round(uocGiay);
    if (!kb.canh.length || !tongCau) kb.bao.push('Chưa có câu đọc nào. Hãy thêm ít nhất một dòng CẢNH: và lời kể bên dưới.');
    if (kb.canh.length > 10) kb.bao.push('Kịch bản có hơn 10 cảnh — nên gom gọn 4 đến 8 cảnh để nhịp phim cuốn và dựng nhanh hơn.');
    if (uocGiay > 160) kb.bao.push('Video ước tính dài hơn 2 phút rưỡi — nên chia làm 2 phần để máy dựng nhanh và ổn định.');
    kb.canh.forEach((c, i) => {
      if (c.chu && c.chu.replace(/\s+/g, '').length > 14) {
        kb.bao.push(`Cảnh ${i + 1}: CHỮ "${c.chu}" hơi dài, nên rút còn 1–3 từ ngắn (dưới 12 chữ cái) cho đẹp.`);
      }
    });
    return kb;
  }
  root.CDParser = { parse, KIEU_LABEL };
})(typeof window !== 'undefined' ? window : globalThis);
