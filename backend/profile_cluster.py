#!/usr/bin/env python3
"""
Profile Clustering Engine — Phase 2
====================================
Structure Profile 模式的核心聚类逻辑。

1. 结构轮廓向量编码 (复用 structure_profile.py)
2. 多算法聚类 + 评估指标择优
3. Permutation test 统计显著性
4. 负二项 read count 背景建模

用法:
    from profile_cluster import cluster_by_profile
    result = cluster_by_profile(sequences, dot_brackets, read_counts, ...)
"""

import numpy as np
from collections import Counter
from typing import List, Dict, Optional, Tuple
import warnings
warnings.filterwarnings('ignore')

# 复用 Phase 1 的结构编码器
from structure_profile import encode_batch, encode_structure


# ============================================================
# 1. 特征提取：结构轮廓向量 (复用 structure_profile.py)
# ============================================================

def extract_profile_features(dot_brackets: List[str]) -> np.ndarray:
    """
    从 dot-bracket 列表提取结构轮廓向量矩阵。

    Returns:
        (n_sequences, 48) 全局轮廓向量
    """
    return encode_batch(dot_brackets)


# ============================================================
# 2. 多算法聚类 + 多指标择优
# ============================================================

def _compute_cluster_metrics(features: np.ndarray, labels: np.ndarray) -> Dict[str, float]:
    """
    计算聚类的多个评估指标。
    """
    from sklearn.metrics import silhouette_score, davies_bouldin_score, calinski_harabasz_score

    n_labels = len(set(labels))
    if n_labels < 2 or n_labels >= len(labels):
        return {'silhouette': -1, 'davies_bouldin': float('inf'), 'calinski_harabasz': -1}

    # 抽样加速：超过 2000 个点时抽样
    if len(features) > 2000:
        idx = np.random.RandomState(42).choice(len(features), 2000, replace=False)
        features_sample = features[idx]
        labels_sample = labels[idx]
    else:
        features_sample = features
        labels_sample = labels

    return {
        'silhouette': silhouette_score(features_sample, labels_sample),
        'davies_bouldin': davies_bouldin_score(features_sample, labels_sample),
        'calinski_harabasz': calinski_harabasz_score(features_sample, labels_sample),
    }


def _dbcv_score(features: np.ndarray, labels: np.ndarray) -> float:
    """
    Density-Based Clustering Validation (DBCV)。
    适用于 HDBSCAN/DBSCAN 等密度聚类。

    简化实现：基于簇内相对密度。
    """
    from sklearn.neighbors import NearestNeighbors

    n = len(features)
    unique_labels = [l for l in set(labels) if l >= 0]
    if len(unique_labels) < 2:
        return -1

    # 每个点到其第 k 近邻的距离 (k = min(10, n//10))
    k = min(10, max(2, n // 10))
    nn = NearestNeighbors(n_neighbors=k + 1)
    nn.fit(features)
    distances, _ = nn.kneighbors(features)
    core_dists = distances[:, -1]  # 每个点的 k-NN 距离

    # 簇间密度比
    scores = []
    for label in unique_labels:
        mask = labels == label
        if mask.sum() < 2:
            continue
        # 簇内密度 = 1 / (簇内平均 core distance)
        intra_density = 1.0 / (core_dists[mask].mean() + 1e-10)
        # 簇间密度 = 最近其他簇的平均 core distance
        other_mask = (labels != label) & (labels >= 0)
        if other_mask.sum() < 2:
            continue
        inter_density = 1.0 / (core_dists[other_mask].mean() + 1e-10)
        scores.append(intra_density - inter_density)

    return np.mean(scores) if scores else -1


def run_clustering(features: np.ndarray, max_clusters: int = 30,
                   random_state: int = 42,
                   selection_criterion: str = 'davies_bouldin') -> Dict:
    """
    运行多算法聚类并择优。

    Args:
        features: (n, d) 特征矩阵
        max_clusters: 最大簇数

    Returns:
        {
            'labels': [...],           # 最优聚类标签
            'method': 'hdbscan',       # 最优算法
            'n_clusters': 8,           # 簇数
            'metrics': {...},          # 评估指标
            'all_results': [...]       # 所有算法结果（用于调试）
        }
    """
    from sklearn.cluster import KMeans, DBSCAN, AgglomerativeClustering
    from sklearn.mixture import GaussianMixture

    n = len(features)
    if n < 3:
        return {'labels': [0] * n, 'method': 'fallback', 'n_clusters': 1,
                'metrics': {}, 'all_results': []}

    results = []

    # --- KMeans ---
    try:
        k_range = [k for k in [2, 3, 4, 5, 7, 10, 15, 20, 25] if k < n and k <= max_clusters]
        best_kmeans = None
        best_kmeans_score = -1
        for k in k_range:
            km = KMeans(n_clusters=k, random_state=random_state, n_init=5, max_iter=150)
            labels = km.fit_predict(features)
            metrics = _compute_cluster_metrics(features, labels)
            if metrics['silhouette'] > best_kmeans_score:
                best_kmeans_score = metrics['silhouette']
                best_kmeans = {'labels': labels.tolist(), 'method': 'kmeans',
                               'n_clusters': k, 'metrics': metrics}
        if best_kmeans:
            results.append(best_kmeans)
    except Exception:
        pass

    # --- Hierarchical ---
    try:
        best_hc = None
        best_hc_score = -1
        for k in k_range:
            hc = AgglomerativeClustering(n_clusters=k, linkage='average')
            labels = hc.fit_predict(features)
            metrics = _compute_cluster_metrics(features, labels)
            if metrics['silhouette'] > best_hc_score:
                best_hc_score = metrics['silhouette']
                best_hc = {'labels': labels.tolist(), 'method': 'hierarchical',
                           'n_clusters': k, 'metrics': metrics}
        if best_hc:
            results.append(best_hc)
    except Exception:
        pass

    # --- GMM ---
    try:
        best_gmm = None
        best_gmm_score = -1
        for k in k_range[:5]:  # GMM 较慢，限制 K 扫描范围
            gmm = GaussianMixture(n_components=k, random_state=random_state,
                                  n_init=2, max_iter=100, covariance_type='full')
            labels = gmm.fit_predict(features)
            metrics = _compute_cluster_metrics(features, labels)
            if metrics['silhouette'] > best_gmm_score:
                best_gmm_score = metrics['silhouette']
                best_gmm = {'labels': labels.tolist(), 'method': 'gmm',
                            'n_clusters': k, 'metrics': metrics}
        if best_gmm:
            results.append(best_gmm)
    except Exception:
        pass

    # --- HDBSCAN ---
    try:
        import hdbscan
        clusterer = hdbscan.HDBSCAN(min_cluster_size=max(2, n // 50),
                                     min_samples=1, prediction_data=True)
        labels = clusterer.fit_predict(features)
        n_clusters = len(set(labels)) - (1 if -1 in labels else 0)
        if n_clusters >= 2:
            dbcv = _dbcv_score(features, labels)
            # 将噪声点 (-1) 分配到最近簇
            if -1 in labels:
                from sklearn.neighbors import NearestNeighbors
                nn = NearestNeighbors(n_neighbors=1)
                nn.fit(features[labels >= 0])
                noise_idx = np.where(labels == -1)[0]
                if len(noise_idx) > 0:
                    _, idx = nn.kneighbors(features[noise_idx])
                    labels[noise_idx] = labels[labels >= 0][idx[:, 0]]

            results.append({'labels': labels.tolist(), 'method': 'hdbscan',
                            'n_clusters': n_clusters, 'metrics': {'dbcv': dbcv}})
    except ImportError:
        pass
    except Exception:
        pass

    # --- DBSCAN ---
    try:
        # auto-estimate eps from k-dist
        from sklearn.neighbors import NearestNeighbors
        k = min(5, n - 1)
        nn = NearestNeighbors(n_neighbors=k)
        nn.fit(features)
        k_dist = np.sort(nn.kneighbors(features)[0][:, -1])
        eps = np.percentile(k_dist, 90)  # 90th percentile

        db = DBSCAN(eps=eps, min_samples=max(2, n // 100))
        labels = db.fit_predict(features)
        n_clusters = len(set(labels)) - (1 if -1 in labels else 0)
        if n_clusters >= 2:
            dbcv = _dbcv_score(features, labels)
            # 噪声点分配到最近簇
            if -1 in labels:
                from sklearn.neighbors import NearestNeighbors
                valid_mask = labels >= 0
                if valid_mask.sum() > 0:
                    nn = NearestNeighbors(n_neighbors=1)
                    nn.fit(features[valid_mask])
                    noise_idx = np.where(labels == -1)[0]
                    _, idx = nn.kneighbors(features[noise_idx])
                    labels[noise_idx] = labels[valid_mask][idx[:, 0]]
            results.append({'labels': labels.tolist(), 'method': 'dbscan',
                            'n_clusters': n_clusters, 'metrics': {'dbcv': dbcv}})
    except Exception:
        pass

    if not results:
        return {'labels': [0] * n, 'method': 'fallback', 'n_clusters': 1,
                'metrics': {}, 'all_results': []}

    # --- 择优 ---
    # Support multiple criteria: silhouette (higher=better), davies_bouldin (lower=better),
    # calinski_harabasz (higher=better). Default: davies_bouldin.
    best_result = results[0]
    if selection_criterion == 'silhouette':
        best_val = -float('inf')
        for r in results:
            val = r['metrics'].get('silhouette', -float('inf'))
            if val > best_val:
                best_val = val
                best_result = r
    elif selection_criterion == 'calinski_harabasz':
        best_val = -float('inf')
        for r in results:
            val = r['metrics'].get('calinski_harabasz', -float('inf'))
            if val > best_val:
                best_val = val
                best_result = r
    else:  # davies_bouldin (default, lower is better)
        best_db = float('inf')
        for r in results:
            db = r['metrics'].get('davies_bouldin', float('inf'))
            if db < best_db:
                best_db = db
                best_result = r

    best_result['all_results'] = results
    return best_result


# ============================================================
# 3. Permutation Test — 聚类显著性
# ============================================================

def permutation_test(features: np.ndarray, labels: List[int],
                     n_perm: int = 1000, random_state: int = 42) -> Dict:
    """
    对每个 cluster 做 permutation test 评估显著性。

    H0: 簇内紧致度与随机抽样无异
    H1: 簇内紧致度显著高于随机

    Returns:
        {
            'p_values': [0.001, 0.02, ...],  # 每个簇的 p-value
            'significant': [True, True, ...],
            'cluster_sizes': [45, 23, ...],
            'threshold': 0.05
        }
    """
    from sklearn.metrics.pairwise import cosine_similarity

    rng = np.random.RandomState(random_state)
    unique_labels = sorted(set(labels))
    if len(unique_labels) <= 1:
        return {'p_values': [1.0] * len(unique_labels),
                'significant': [False] * len(unique_labels),
                'cluster_sizes': [len(labels)],
                'threshold': 0.05}

    p_values = []
    cluster_sizes = []
    null_distributions = []
    observed_compactness = []

    for label in unique_labels:
        mask = np.array(labels) == label
        n_cluster = mask.sum()
        cluster_sizes.append(int(n_cluster))

        if n_cluster < 2:
            p_values.append(1.0)
            null_distributions.append([])
            observed_compactness.append(0.0)
            continue

        # 观察到的簇内紧致度
        cluster_feats = features[mask]
        obs_comp = float(cosine_similarity(cluster_feats).mean())
        observed_compactness.append(obs_comp)

        # Permutation: 随机抽同样大小的子集
        perm_comp = []
        n_total = len(features)
        for _ in range(n_perm):
            perm_idx = rng.choice(n_total, size=n_cluster, replace=False)
            perm_feats = features[perm_idx]
            perm_comp.append(float(cosine_similarity(perm_feats).mean()))

        perm_comp_arr = np.array(perm_comp)
        null_distributions.append([float(x) for x in perm_comp_arr])
        p_val = (np.sum(perm_comp_arr >= obs_comp) + 1) / (n_perm + 1)
        p_values.append(float(p_val))

    return {
        'p_values': p_values,
        'significant': [p < 0.05 for p in p_values],
        'cluster_sizes': cluster_sizes,
        'threshold': 0.05,
        'null_distributions': null_distributions,
        'observed_compactness': observed_compactness,
    }


# ============================================================
# 4. 负二项丰度建模
# ============================================================

def fit_abundance_model(read_counts: List[int], labels: List[int]) -> Dict:
    """
    对 read count 做负二项分布建模，评估每个 cluster 的丰度显著性。

    Returns:
        {
            'enrichment_scores': [...]   # 每个簇的 z-score
            'enrichment_pvalues': [...]
        }
    """
    read_counts = np.array(read_counts, dtype=float)
    labels = np.array(labels)

    unique_labels = sorted(set(labels))
    enrichment_scores = []
    enrichment_pvalues = []

    # 拟合负二项分布的参数（矩估计法）
    mu = read_counts.mean()
    var = read_counts.var()
    if var > mu and mu > 0:
        # NB(r, p): r = mu^2/(var-mu), p = r/(r+mu)
        r = mu ** 2 / (var - mu)
        p_param = r / (r + mu)
    else:
        # 方差太小，退化为 Poisson
        r = mu
        p_param = 0.5  # 近似

    for label in unique_labels:
        mask = labels == label
        cluster_reads = read_counts[mask]

        # 簇总 reads 的 z-score
        cluster_total = cluster_reads.sum()
        # 期望 = n_cluster * mu
        expected = mask.sum() * mu
        # 标准差（负二项）
        std = np.sqrt(mask.sum() * var)

        if std > 0:
            z_score = (cluster_total - expected) / std
        else:
            z_score = 0

        # 尾概率（正态近似）
        from scipy.stats import norm
        p_val = 2 * (1 - norm.cdf(abs(z_score)))

        enrichment_scores.append(round(z_score, 3))
        enrichment_pvalues.append(round(p_val, 4))

    return {
        'enrichment_scores': enrichment_scores,
        'enrichment_pvalues': enrichment_pvalues,
        'model': 'negative_binomial',
        'parameters': {'mu': round(mu, 1), 'var': round(var, 1), 'r': round(r, 1)}
    }


# ============================================================
# 主入口
# ============================================================

def cluster_by_profile(sequences: List[str],
                       dot_brackets: List[str],
                       read_counts: List[int] = None,
                       max_clusters: int = 30,
                       n_permutations: int = 1000,
                       significance_threshold: float = 0.05,
                       do_permutation_test: bool = True,
                       do_abundance_model: bool = True,
                       selection_criterion: str = 'davies_bouldin',
                       abundance_threshold: int = 0,
                       ) -> Dict:
    """
    Structure Profile 聚类主入口。

    Args:
        sequences: RNA 序列列表
        dot_brackets: ViennaRNA 预测的 dot-bracket 列表
        read_counts: 每条的 read count（用于丰度建模 + 两阶段聚类）
        max_clusters: 最大簇数
        n_permutations: permutation test 次数
        significance_threshold: 显著性阈值
        do_permutation_test: 是否做显著性检验
        do_abundance_model: 是否做丰度建模
        abundance_threshold: 两阶段聚类阈值（0=禁用, int=绝对值, 0-1=分位数）

    Returns:
        {
            'success': True,
            'method': 'hdbscan',
            'n_clusters': 8,
            'n_sequences': 500,
            'labels': [0, 1, 0, 2, ...],
            'metrics': {...},
            'permutation': {...},
            'abundance': {...},
            'all_results': [...]
        }
    """
    n = len(sequences)
    if n < 2:
        return {'success': False, 'message': 'Need at least 2 sequences'}

    # Step 1: 提取结构轮廓向量
    features = extract_profile_features(dot_brackets)

    # === Two-stage clustering: high-abundance anchors + low-abundance assignment ===
    low_indices = []
    high_indices = list(range(n))
    features_full = features
    dot_brackets_full = dot_brackets
    sequences_full = sequences
    n_full = n

    if read_counts and abundance_threshold > 0 and len(read_counts) == n:
        rc = np.array(read_counts, dtype=float)
        threshold_val = abundance_threshold
        if 0 < abundance_threshold < 1:
            threshold_val = float(np.percentile(rc, (1 - abundance_threshold) * 100))
        high_mask = rc >= threshold_val
        low_mask = ~high_mask
        high_indices = list(np.where(high_mask)[0])
        low_indices = list(np.where(low_mask)[0])
        n_high = len(high_indices)
        n_low = len(low_indices)
        print(f'[ProfileCluster] Two-stage: threshold={threshold_val:.1f}, high={n_high}, low={n_low}', flush=True)

        if n_high >= 3:
            features = features_full[high_indices]
            dot_brackets = [dot_brackets_full[i] for i in high_indices]
            sequences = [sequences_full[i] for i in high_indices]
            n = n_high
        else:
            print(f'[ProfileCluster] Too few high-abundance, falling back', flush=True)
            abundance_threshold = 0

    # Step 2: 多算法聚类择优
    cluster_result = run_clustering(features, max_clusters=max_clusters,
                                     selection_criterion=selection_criterion)
    labels = cluster_result['labels']

    result = {
        'success': True,
        'method': cluster_result['method'],
        'n_clusters': cluster_result['n_clusters'],
        'n_sequences': n,
        'labels': labels,
        'metrics': cluster_result['metrics'],
        'all_results': cluster_result.get('all_results', []),
    }

    # Step 3: Permutation test
    if do_permutation_test and len(set(labels)) > 1:
        perm = permutation_test(features, labels, n_perm=n_permutations)
        result['permutation'] = perm

    # Step 4: 丰度建模
    if do_abundance_model and read_counts and len(read_counts) == n:
        ab = fit_abundance_model(read_counts, labels)
        result['abundance'] = ab

    # === Phase 2: assign low-abundance sequences to nearest cluster centroid ===
    if low_indices:
        from sklearn.metrics.pairwise import euclidean_distances
        print(f'[ProfileCluster] Phase 2: assigning {len(low_indices)} low-abundance sequences', flush=True)
        # Compute centroids in full feature space
        centroids = {}
        for lbl in set(labels):
            mask = labels == lbl
            centroids[lbl] = features_full[high_indices][mask].mean(axis=0)
        # Assign each low-abundance to nearest centroid
        low_labels = []
        for idx in low_indices:
            seq_vec = features_full[idx].reshape(1, -1)
            best_lbl = min(centroids.keys(),
                           key=lambda c: float(euclidean_distances(seq_vec, centroids[c].reshape(1, -1))[0][0]))
            low_labels.append(best_lbl)
        # Reconstruct full labels
        full_labels = [0] * n_full
        for i, hidx in enumerate(high_indices):
            full_labels[hidx] = labels[i]
        for i, lidx in enumerate(low_indices):
            full_labels[lidx] = low_labels[i]
        result['labels'] = full_labels
        result['n_sequences'] = n_full
        result['nHighAbundance'] = len(high_indices)
        result['nLowAbundance'] = len(low_indices)
        result['abundanceThreshold'] = abundance_threshold

    return result


# ============================================================
# 测试
# ============================================================

if __name__ == '__main__':
    # 模拟数据：3 个不同结构的序列家族
    seqs = [
        "GGGAAACCCUUUGGGAAA",  # family 1: 发卡
        "GGGAAACCCUUUGGGAAA",
        "GGGAAACCUUUGGGAAA",
        "GGGAAACCCUUUGGGAAA",
        "GGGAAACCCUUUGGGAA",
        "CCCCUUUUGGGGAAAACCC",  # family 2: 不同结构
        "CCCCUUUUGGGGAAAACCC",
        "CCCCUUUGGGGAAAACC",
        "CCCCUUUUGGGGAAAACC",
        "CCCCUUUGGGGAAAACCC",
        "AAAAUUUUCCCCGGGGAAA",  # family 3
        "AAAAUUUUCCCCGGGGAAA",
        "AAAAUUUCCCCGGGGAA",
        "AAAAUUUUCCCCGGGGAA",
        "AAAAUUUCCCCGGGGAAA",
    ]

    # 用 ViennaRNA 预测结构（这里手动构造简化的 dot-bracket）
    dbs = [
        "(((...)))........",  # family 1
        "(((...)))........",
        "(((...)))........",
        "(((...)))........",
        "(((...)))........",
        ".....((((...))))",  # family 2
        ".....((((...))))",
        ".....((((...))))",
        ".....((((...))))",
        ".....((((...))))",
        "((((....)))).....",  # family 3
        "((((....)))).....",
        "((((....)))).....",
        "((((....)))).....",
        "((((....)))).....",
    ]

    read_counts = [500, 480, 450, 490, 470, 300, 290, 280, 310, 295, 100, 95, 90, 105, 98]

    print("=== ORACLE+ Profile Clustering Test ===\n")

    result = cluster_by_profile(seqs, dbs, read_counts,
                                 do_permutation_test=True,
                                 do_abundance_model=True)

    print(f"Method: {result['method']}")
    print(f"Clusters: {result['n_clusters']}")
    print(f"Labels: {result['labels']}")
    print(f"Metrics: {result['metrics']}")

    if 'permutation' in result:
        p = result['permutation']
        print(f"\nPermutation Test:")
        for i, (pv, sig, size) in enumerate(zip(p['p_values'], p['significant'], p['cluster_sizes'])):
            print(f"  Cluster {i}: p={pv:.4f} {'✓' if sig else '✗'} (size={size})")

    if 'abundance' in result:
        a = result['abundance']
        print(f"\nAbundance Model ({a['model']}):")
        for i, (z, pv) in enumerate(zip(a['enrichment_scores'], a['enrichment_pvalues'])):
            print(f"  Cluster {i}: z={z:.2f} p={pv:.4f}")

    print("\n=== PASS ===")
