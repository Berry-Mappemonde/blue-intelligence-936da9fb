// Shared MATLAB helpers for M6. The committed matlab/multi_hazard_synthesis.m
// file ends with this exact text. No toolbox, no network, no score.

export const M6_MATLAB_HELPERS = `function tf = is_stale(timestamp_days, asof_days)
% Days are datenum values. A missing time is not stale.
% True only when the timestamp is more than 7 days before asof.
if ~isfinite(timestamp_days) || ~isfinite(asof_days)
    tf = false;
    return;
end
tf = (asof_days - timestamp_days) > 7;
end

function out = reject_sentinel(number, text, has_text)
% -999, MM, NaN and empty text become NaN. A finite number is unchanged.
if has_text
    token = strtrim(string(text));
    if strlength(token) == 0 || strcmpi(token, "MM") || strcmpi(token, "NaN") || token == "-999" || token == "-999.0"
        out = NaN;
        return;
    end
    out = number;
    return;
end
if ~isfinite(number) || number == -999
    out = NaN;
else
    out = number;
end
end

function idx = headline_index(fact_id, value, kind)
% Smallest fact id among finite measured, else computed, else user_input. 0 if none.
n = numel(value);
best_rank = 99;
idx = 0;
for k = 1:n
    if ~isfinite(value(k))
        continue;
    end
    token = kind{k};
    if strcmp(token, 'measured')
        rank = 1;
    elseif strcmp(token, 'computed')
        rank = 2;
    elseif strcmp(token, 'user_input')
        rank = 3;
    else
        continue;
    end
    if idx == 0 || rank < best_rank || (rank == best_rank && string(fact_id{k}) < string(fact_id{idx}))
        best_rank = rank;
        idx = k;
    end
end
end

function tf = cascade_ok(status_left, status_right)
% A pathway is listed only when both hazards are present.
tf = strcmp(status_left, 'present') && strcmp(status_right, 'present');
end

function ranks = ordinal_rank(module_id, value, unit, kind)
% Competition rank, descending, for measured values that share a unit.
% Fewer than two peers leaves NaN. No weights.
n = numel(value);
ranks = nan(n, 1);
seen = false(n, 1);
for u = 1:n
    if seen(u) || ~is_measured_rank(kind{u}, value(u), unit{u})
        continue;
    end
    peers = u;
    for v = u + 1:n
        if is_measured_rank(kind{v}, value(v), unit{v}) && strcmp(unit{v}, unit{u})
            peers(end + 1) = v; %#ok<AGROW>
        end
    end
    seen(peers) = true;
    if numel(peers) < 2
        continue;
    end
    order = sort_peers(peers, value, module_id);
    for p = 1:numel(order)
        if p == 1 || value(order(p)) ~= value(order(p - 1))
            rank = p;
        end
        ranks(order(p)) = rank;
    end
end
end

function tf = is_measured_rank(token, number, unit_text)
tf = strcmp(token, 'measured') && isfinite(number) && strlength(strtrim(string(unit_text))) > 0;
end

function order = sort_peers(peers, value, module_id)
order = peers;
for a = 1:numel(order)
    best = a;
    for b = a + 1:numel(order)
        ib = order(b);
        ia = order(best);
        if value(ib) > value(ia) || (value(ib) == value(ia) && string(module_id{ib}) < string(module_id{ia}))
            best = b;
        end
    end
    tmp = order(a);
    order(a) = order(best);
    order(best) = tmp;
end
end
`;
