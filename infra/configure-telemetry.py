#!/usr/bin/env python3
"""Create only Movie Vote's private, expiring CloudFront v2 log delivery.

Prints a plan unless --apply is supplied. Uses existing local AWS credentials.
No IAM roles, application servers, API credentials or paid subscriptions.
"""
import argparse
import json
import boto3
from botocore.exceptions import ClientError

FIELDS = ['date', 'time', 'cs-method', 'cs-uri-stem', 'sc-status', 'cs(User-Agent)', 'x-edge-result-type']
SOURCE = 'movie-vote-usage'
DESTINATION = 'movie-vote-private-usage'


def setup(args):
    bucket = f'movie-vote-access-logs-{args.account}'
    plan = {'bucket': bucket, 'region': 'eu-west-2', 'expirationDays': 14,
            'publicAccess': False, 'fields': FIELDS, 'distribution': args.distribution,
            'newIamRoles': False}
    if not args.apply:
        print(json.dumps(plan, indent=2))
        return
    session = boto3.Session()
    assert session.client('sts').get_caller_identity()['Account'] == args.account, 'Unexpected AWS account'
    s3 = session.client('s3', region_name='eu-west-2')
    logs = session.client('logs', region_name='us-east-1')
    # Refuse older SDKs that would silently fall back to full request logs.
    assert 'recordFields' in logs.meta.service_model.operation_model('CreateDelivery').input_shape.members
    cf_arn = f'arn:aws:cloudfront::{args.account}:distribution/{args.distribution}'
    session.client('cloudfront').get_distribution(Id=args.distribution)
    try:
        s3.head_bucket(Bucket=bucket, ExpectedBucketOwner=args.account)
        tags = s3.get_bucket_tagging(Bucket=bucket)['TagSet']
        assert {'Key': 'Project', 'Value': 'movie-vote-usage'} in tags, 'Refusing to modify an unrelated bucket'
    except ClientError as e:
        if e.response['Error']['Code'] not in ('404', 'NoSuchBucket'):
            raise
        s3.create_bucket(Bucket=bucket, CreateBucketConfiguration={'LocationConstraint': 'eu-west-2'},
                         ObjectOwnership='BucketOwnerEnforced')
        s3.put_bucket_tagging(Bucket=bucket, Tagging={'TagSet': [{'Key': 'Project', 'Value': 'movie-vote-usage'}]})
    s3.put_public_access_block(Bucket=bucket, PublicAccessBlockConfiguration={
        'BlockPublicAcls': True, 'IgnorePublicAcls': True, 'BlockPublicPolicy': True, 'RestrictPublicBuckets': True})
    s3.put_bucket_ownership_controls(Bucket=bucket, OwnershipControls={'Rules': [{'ObjectOwnership': 'BucketOwnerEnforced'}]})
    s3.put_bucket_encryption(Bucket=bucket, ServerSideEncryptionConfiguration={'Rules': [
        {'ApplyServerSideEncryptionByDefault': {'SSEAlgorithm': 'AES256'}}]})
    s3.put_bucket_lifecycle_configuration(Bucket=bucket, LifecycleConfiguration={'Rules': [{
        'ID': 'expire-private-usage', 'Status': 'Enabled', 'Filter': {'Prefix': ''},
        'Expiration': {'Days': 14}, 'AbortIncompleteMultipartUpload': {'DaysAfterInitiation': 1}}]})
    conditions = {'StringEquals': {'aws:SourceAccount': args.account},
                  'ArnLike': {'aws:SourceArn': f'arn:aws:logs:us-east-1:{args.account}:*'}}
    policy = {'Version': '2012-10-17', 'Statement': [
        {'Sid': 'LogDeliveryCheck', 'Effect': 'Allow', 'Principal': {'Service': 'delivery.logs.amazonaws.com'},
         'Action': ['s3:GetBucketAcl', 's3:ListBucket'], 'Resource': f'arn:aws:s3:::{bucket}', 'Condition': conditions},
        {'Sid': 'LogDeliveryWrite', 'Effect': 'Allow', 'Principal': {'Service': 'delivery.logs.amazonaws.com'},
         'Action': 's3:PutObject', 'Resource': f'arn:aws:s3:::{bucket}/AWSLogs/{args.account}/*',
         'Condition': {**conditions, 'StringEquals': {**conditions['StringEquals'], 's3:x-amz-acl': 'bucket-owner-full-control'}}},
        {'Sid': 'RequireTLS', 'Effect': 'Deny', 'Principal': '*', 'Action': 's3:*',
         'Resource': [f'arn:aws:s3:::{bucket}', f'arn:aws:s3:::{bucket}/*'],
         'Condition': {'Bool': {'aws:SecureTransport': 'false'}}}
    ]}
    s3.put_bucket_policy(Bucket=bucket, Policy=json.dumps(policy))
    try:
        existing = logs.get_delivery_source(name=SOURCE)['deliverySource']
        assert existing['resourceArns'] == [cf_arn], 'Source name is already used for another resource'
    except logs.exceptions.ResourceNotFoundException:
        pass
    logs.put_delivery_source(name=SOURCE, resourceArn=cf_arn, logType='ACCESS_LOGS')
    try:
        existing = logs.get_delivery_destination(name=DESTINATION)['deliveryDestination']
        assert existing['deliveryDestinationConfiguration']['destinationResourceArn'] == f'arn:aws:s3:::{bucket}'
    except logs.exceptions.ResourceNotFoundException:
        pass
    dest = logs.put_delivery_destination(name=DESTINATION, outputFormat='json',
        deliveryDestinationConfiguration={'destinationResourceArn': f'arn:aws:s3:::{bucket}'})['deliveryDestination']
    deliveries = []
    for page in logs.get_paginator('describe_deliveries').paginate():
        deliveries.extend(page.get('deliveries', []))
    existing = [d for d in deliveries if d['deliverySourceName'] == SOURCE and d['deliveryDestinationArn'] == dest['arn']]
    if existing:
        delivery_id = existing[0]['id']
        logs.update_delivery_configuration(id=delivery_id, recordFields=FIELDS)
    else:
        delivery_id = logs.create_delivery(deliverySourceName=SOURCE,
            deliveryDestinationArn=dest['arn'], recordFields=FIELDS)['delivery']['id']
    delivery = logs.get_delivery(id=delivery_id)['delivery']
    assert set(delivery['recordFields']) == set(FIELDS), 'Unexpected log fields; inspect before enabling app events'
    print(json.dumps({**plan, 'deliveryId': delivery_id, 'status': 'configured'}, indent=2))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--account', required=True)
    parser.add_argument('--distribution', required=True)
    parser.add_argument('--apply', action='store_true')
    setup(parser.parse_args())
