const labels = { draft: '草稿', submitted: '已提交', paid: '已付款' };
module.exports = status => labels[status];
