function multi_hazard_synthesis()
% Blue Intelligence M6 multi-hazard synthesis.
% Standalone core MATLAB. No toolbox, no network, no score, no weights.
% Not for navigation.
% Ne pas utiliser pour la navigation.
% Formula example (not a live observation).
% Cascade rules, emitted only when both statuses are present:
%   storm-surge + plumes   10.1073/pnas.1620325114  Moftakhari et al. 2017
%   mhw + hypoxia          10.1126/science.aam7240  Breitburg et al. 2018
%   plumes + hypoxia       10.5194/bg-7-585-2010    Rabalais et al. 2010
%   sargassum + hypoxia    10.1016/j.marpolbul.2017.06.057  van Tussenbroek et al. 2017
%   storm-surge + salt     10.1007/s10040-009-0514-3  Barlow and Reichard 2010
% Wahl et al. 2015 (doi:10.1038/nclimate2736) is the surge-plus-rainfall pathway.
% No rainfall module is on this ledger, so that pathway is not linked.

asof = datenum(2026, 12, 4);
on_limit = datenum(2026, 11, 27);
if is_stale(on_limit, asof)
    error('exactly 7 days must not be stale');
end
if ~is_stale(on_limit - 1/86400000, asof)
    error('older than 7 days must be stale');
end
if is_stale(NaN, asof)
    error('missing time must not be stale');
end

if ~isnan(reject_sentinel(-999, '', false))
    error('sentinel -999');
end
if ~isnan(reject_sentinel(0, 'MM', true))
    error('sentinel MM');
end
if ~isnan(reject_sentinel(0, 'NaN', true))
    error('sentinel NaN');
end
if ~isnan(reject_sentinel(0, '   ', true))
    error('sentinel empty');
end
if reject_sentinel(0.5, '', false) ~= 0.5
    error('measured value changed');
end

fact_id = {'m2:m-b'; 'm2:m-a'; 'm2:0'; 'm2:1'};
raw = [1.25; 0.5; 9; -999];
kind = {'measured'; 'measured'; 'computed'; 'measured'};
value = raw;
for k = 1:numel(raw)
    value(k) = reject_sentinel(raw(k), '', false);
end
idx = headline_index(fact_id, value, kind);
if idx ~= 2 || value(idx) ~= 0.5
    error('headline drift');
end

if cascade_ok('present', 'absent')
    error('cascade emitted while one side is absent');
end
if ~cascade_ok('present', 'present')
    error('cascade missing while both sides are present');
end
if cascade_ok('present', 'stale')
    error('cascade emitted while one side is stale');
end

module_id = {'m1'; 'storm-surge'; 'mhw'};
rank_value = [2; 0.5; 9];
rank_unit = {'m'; 'm'; 'm'};
rank_kind = {'measured'; 'measured'; 'computed'};
ranks = ordinal_rank(module_id, rank_value, rank_unit, rank_kind);
if ranks(1) ~= 1 || ranks(2) ~= 2 || ~isnan(ranks(3))
    error('rank drift');
end

tie_id = {'m1'; 'storm-surge'; 'plumes'};
tie_value = [5; 5; 1];
tie_unit = {'m'; 'm'; 'm'};
tie_kind = {'measured'; 'measured'; 'measured'};
tie_ranks = ordinal_rank(tie_id, tie_value, tie_unit, tie_kind);
if tie_ranks(1) ~= 1 || tie_ranks(2) ~= 1 || tie_ranks(3) ~= 3
    error('tie rank drift');
end

solo = ordinal_rank({'mhw'}, [28.4], {'degC'}, {'measured'});
if ~isnan(solo(1))
    error('solo rank drift');
end

fprintf('headline %g\n', value(idx));
fprintf('Not for navigation.\n');
fprintf('Ne pas utiliser pour la navigation.\n');
end

function tf = is_stale(timestamp_days, asof_days)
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
